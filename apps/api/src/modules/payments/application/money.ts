import type { PaymentMethod } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch } from '../../identity/index.ts'
import { applyPayment, checkForPayment, type PaymentOptions } from '../../ordering/index.ts'
import type { CardSeen } from '../infrastructure/card.ts'
import { matchDepositInvoice } from './deposit-invoices.ts'
import { saveReceipt } from './receipts.ts'

export type Purpose = 'check' | 'deposit' | 'gift_card' | 'store_credit' | 'house_account'

/** Money that was received, as one row of payments.payment. */
export interface Money {
  paymentId: string
  purpose: Purpose
  method: PaymentMethod
  amountFils: number
  tipFils: number
  roundingFils?: number
  tenderedFils?: number | null
  pass?: boolean
  /** This is the tip from the slip of that card payment, added afterwards. */
  tipsPaymentId?: string
  /** The payment link it was paid through. */
  linkId?: string
  /** The card as the company or the machine told it. */
  card?: CardSeen | undefined
  checkId?: string | null
  /** For money that is not for a bill: the reservation, card or account it belongs to. */
  referenceId?: string | null
  guestId: string | null
  /** Whose tip it is. */
  staffId: string | null
  shiftId: string | null
  provider?: string | null
  providerRef?: string | null
  detail?: string | null
  valueAccountId?: string | null
  /** A deposit for a booking: by default one paid online, which only bookings are. */
  booking?: boolean
  /** Cash handed over in another currency, and what it was taken to be worth. */
  foreign?: { currency: string; minor: number; fils: number } | null
}

export const today = async (ctx: Ctx) => businessDay(ctx.now, (await getBranch(ctx, ctx.branch)).closingHour)

const NIGHT_VENUES = new Set(['bar', 'nightclub', 'lounge', 'shisha'])

/**
 * The trading day money belongs to. Where nights run late, money taken after the closing hour into a shift still open
 * from last night belongs to that night.
 */
async function nightOf(ctx: Ctx, shiftId: string | null): Promise<string> {
  const day = await today(ctx)
  if (!shiftId || !(await getBranch(ctx, ctx.branch)).venueTypes.some((v) => NIGHT_VENUES.has(v))) return day
  const shift = await ctx.tx
    .selectFrom('payments.shift')
    .select('businessDay')
    .where('id', '=', shiftId)
    .executeTakeFirst()
  return shift?.businessDay === addDays(day, -1) ? shift.businessDay : day
}

export const takenBy = (ctx: Ctx) =>
  ctx.actor.kind === 'user'
    ? { takenBy: ctx.actor.id, takenByName: ctx.actor.name }
    : { takenBy: null, takenByName: null }

/** One thing happens to a check's money at a time: two tills, a double tap and a webhook all queue here. */
export const lockCheckMoney = (ctx: Ctx, checkId: string) => ctx.lock(`payments.check:${checkId}`)

/** Payments that may still take money for a bill: at a card machine, on a payment page, or not known yet. */
const holding = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('payments.attempt')
    .where('payments.attempt.kind', '=', 'charge')
    .where('payments.attempt.state', 'in', ['waiting', 'in_doubt'])
    // A sale the card machine says never happened holds nothing of the bill, though a manager still has to see it.
    .where((eb) =>
      eb.or([
        eb('payments.attempt.problem', 'is', null),
        eb('payments.attempt.problem', '<>', 'machine_declined'),
      ]),
    )
    .where((eb) =>
      // An online page holds its money for as long as it can still be paid, not a minute less.
      eb.or([
        eb('payments.attempt.method', '<>', 'online'),
        eb('payments.attempt.state', '=', 'in_doubt'),
        eb('payments.attempt.expiresAt', '>', ctx.now.toISOString()),
      ]),
    )

/**
 * What is already being paid on a check and not yet known: a card the terminal has, a page a guest has open, money
 * that arrived and somebody must still look at. Nobody else may take that part.
 */
export async function reservedFils(ctx: Ctx, checkId: string, exceptId?: string): Promise<number> {
  let query = holding(ctx)
    .select(sql<number>`coalesce(sum(amount_fils), 0)::int`.as('fils'))
    .where('checkId', '=', checkId)
  if (exceptId) query = query.where('id', '<>', exceptId)
  return (await query.executeTakeFirstOrThrow()).fils
}

export interface WaitingMoney {
  amountFils: number
  at: string
  /** The drawer of the till that asked for it. Null where whoever asked has no drawer open. */
  till: string | null
}

/**
 * What the card machines of this branch are still waited for, bill by bill, oldest first. A guest's own payment page
 * may stay open for long and is left out: money that comes too late there is kept and put to a person.
 */
export async function moneyWaiting(ctx: Ctx): Promise<Map<string, WaitingMoney[]>> {
  const rows = await holding(ctx)
    .leftJoin('payments.shift', 'payments.shift.id', 'payments.attempt.shiftId')
    .select([
      'payments.attempt.checkId',
      'payments.attempt.amountFils',
      'payments.attempt.startedAt',
      'payments.shift.drawer',
    ])
    .where('payments.attempt.branchId', '=', ctx.branch)
    .where('payments.attempt.checkId', 'is not', null)
    .where('payments.attempt.method', '=', 'card')
    .orderBy('payments.attempt.startedAt')
    .execute()
  const bills = new Map<string, WaitingMoney[]>()
  for (const row of rows) {
    const id = row.checkId as string
    const one = { amountFils: row.amountFils, at: row.startedAt, till: row.drawer }
    bills.set(id, [...(bills.get(id) ?? []), one])
  }
  return bills
}

export const findPayment = (ctx: Ctx, paymentId: string) =>
  ctx.tx.selectFrom('payments.payment').selectAll().where('id', '=', paymentId).executeTakeFirst()

/**
 * Writes the money down and announces it. The ledger books it under the payment's id, which is also the id on the
 * invoice, so it is counted once.
 */
export async function bookMoney(
  ctx: Ctx,
  money: Money,
  about: { orderId?: string | null; invoiceId?: string | null } = {},
): Promise<void> {
  const referenceId = money.checkId ?? money.referenceId ?? money.paymentId
  const day = await nightOf(ctx, money.shiftId)
  await ctx.tx
    .insertInto('payments.payment')
    .values({
      id: money.paymentId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      purpose: money.purpose,
      method: money.method,
      amountFils: money.amountFils,
      tipFils: money.tipFils,
      roundingFils: money.roundingFils ?? 0,
      tenderedFils: money.tenderedFils ?? null,
      checkId: money.checkId ?? null,
      orderId: about.orderId ?? null,
      referenceId,
      guestId: money.guestId,
      staffId: money.staffId,
      ...takenBy(ctx),
      shiftId: money.shiftId,
      businessDay: day,
      takenAt: ctx.now.toISOString(),
      provider: money.provider ?? null,
      providerRef: money.providerRef ?? null,
      detail: money.detail ?? null,
      valueAccountId: money.valueAccountId ?? null,
      foreignCurrency: money.foreign?.currency ?? null,
      foreignMinor: money.foreign?.minor ?? null,
      foreignFils: money.foreign?.fils ?? null,
      invoiceId: about.invoiceId ?? null,
      tipsPaymentId: money.tipsPaymentId ?? null,
      linkId: money.linkId ?? null,
      cardScheme: money.card?.scheme ?? null,
      cardArea: money.card?.area ?? null,
    })
    .execute()
  await ctx.emit('payments.captured', {
    paymentId: money.paymentId,
    purpose: money.purpose,
    referenceId,
    method: money.method,
    amountFils: money.amountFils,
    tipFils: money.tipFils,
    guestId: money.guestId,
    staffId: money.staffId,
    shiftId: money.shiftId,
    businessDay: day,
    ...(money.pass ? { pass: true } : {}),
    ...(money.tipsPaymentId
      ? { tipOf: money.tipsPaymentId, ...(about.invoiceId ? { invoiceId: about.invoiceId } : {}) }
      : {}),
  })
  await ctx.live('payments', { id: money.paymentId })
  if (money.purpose === 'deposit') {
    await matchDepositInvoice(ctx, money.paymentId, money.booking ?? money.method === 'online')
  } else if (money.method === 'deposit' && money.valueAccountId) {
    await matchDepositInvoice(ctx, money.valueAccountId)
  }
}

/** Takes money off a check through ordering, which issues the invoice with the last of it, and writes it down. */
export async function payCheck(
  ctx: Ctx,
  money: Money & { checkId: string },
  options: PaymentOptions = {},
): Promise<{ openFils: number; invoiceId: string | null; orderClosed: boolean }> {
  const check = await checkForPayment(ctx, money.checkId)
  const result = await applyPayment(
    ctx,
    money.checkId,
    {
      paymentId: money.paymentId,
      method: money.method,
      amountFils: money.amountFils,
      tipFils: money.tipFils,
    },
    options,
  )
  await bookMoney(
    ctx,
    { ...money, roundingFils: options.roundingFils ?? 0 },
    { orderId: check?.orderId ?? null, invoiceId: result.invoiceId },
  )
  if (result.invoiceId) await saveReceipt(ctx, money.checkId, result.invoiceId)
  return { openFils: result.openFils, invoiceId: result.invoiceId, orderClosed: result.orderClosed }
}
