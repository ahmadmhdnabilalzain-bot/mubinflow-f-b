import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { AppError, conflict } from '../../../platform/errors.ts'
import { feeProfile, getInvoice, issueInvoice } from '../../tax/index.ts'
import { activeAccount } from './account.ts'
import { depositList, lockDeposit, openDeposits } from './deposits.ts'
import { bookMoney } from './money.ts'
import { onlinePayment, startOnlinePayment } from './online.ts'
import { creditInvoice } from './owed-refunds.ts'
import { returnOnlineDeposit } from './refunds.ts'

/** The money of a booking: its deposit, and the fee the guest agreed to. */

/** What has been received for each booking and not given back, wherever it is now: held or on a bill. */
export async function bookingMoney(
  ctx: Ctx,
  reservationIds: readonly string[],
): Promise<Map<string, number>> {
  if (reservationIds.length === 0) return new Map()
  const { rows } = await sql<{ id: string; fils: number }>`
    select d.reference_id as id,
      sum(d.amount_fils - coalesce((select sum(r.amount_fils) from payments.refund r where r.payment_id = d.id), 0))::int
        as fils
    from payments.payment d
    where d.purpose = 'deposit' and d.reference_id in (${sql.join([...reservationIds])})
    group by d.reference_id
  `.execute(ctx.tx)
  return new Map(rows.map((r) => [r.id, r.fils]))
}

/** What became of a booking's deposit: how much paid its bill, and what of the rest is the guest's again. */
export async function bookingDepositUse(
  ctx: Ctx,
  reservationId: string,
): Promise<{ usedFils: number; backFils: number }> {
  const paid = (await bookingMoney(ctx, [reservationId])).get(reservationId) ?? 0
  const mine = (await openDeposits(ctx)).filter((d) => d.referenceId === reservationId)
  const held = await depositList(ctx, mine)
  return {
    usedFils: paid - held.reduce((sum, d) => sum + d.leftFils, 0),
    backFils: held.filter((d) => d.toReturn).reduce((sum, d) => sum + d.leftFils, 0),
  }
}

/** Whether the restaurant can take money online at all. */
export const takesOnline = async (ctx: Ctx) => !!(await activeAccount(ctx))

/** A page where the guest pays what is still missing of the deposit. */
export async function payBookingDeposit(
  ctx: Ctx,
  input: {
    reservationId: string
    amountFils: number
    returnPath: string
    language: 'en' | 'ar'
  },
): Promise<{ payUrl: string }> {
  const paid = (await bookingMoney(ctx, [input.reservationId])).get(input.reservationId) ?? 0
  const due = input.amountFils - paid
  if (due <= 0) throw conflict('deposit_paid', 'The deposit is already paid')
  const { payUrl } = await startOnlinePayment(ctx, {
    purpose: 'deposit',
    reference: input.reservationId,
    amountFils: due,
    tipFils: 0,
    returnPath: input.returnPath,
    language: input.language,
  })
  return { payUrl }
}

/** Asks the payment company about pages still open, so that a guest coming back sees what happened. */
export async function checkBookingPayments(ctx: Ctx, reservationId: string): Promise<void> {
  const waiting = await ctx.tx
    .selectFrom('payments.attempt')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('reference', '=', reservationId)
    .where('purpose', '=', 'deposit')
    .where('state', '=', 'waiting')
    .execute()
  for (const { id } of waiting) await onlinePayment(ctx, id)
}

const stableId = async (ctx: Ctx, ...parts: string[]) =>
  (await sql<{ id: string }>`select platform.stable_id(${sql.join(parts)}) as id`.execute(ctx.tx)).rows[0]
    ?.id as string

/**
 * The deposits still held for a booking, locked, so that a till using or returning one at the same moment waits or is
 * waited for.
 */
async function heldFor(ctx: Ctx, reservationId: string) {
  const mine = async () => (await openDeposits(ctx)).filter((d) => d.referenceId === reservationId)
  for (const id of (await mine()).map((d) => d.id).sort()) await lockDeposit(ctx, id)
  return mine()
}

/** The reason on the refunds of a fee that was undone: such a fee may be taken again. */
const BROUGHT_BACK = 'Booking brought back'

/**
 * The bills a booking's fee was kept on. A bill has one invoice, so each time more is kept it is under its own number,
 * worked out from all that was kept until then.
 */
async function feeBills(ctx: Ctx, reservationId: string) {
  const bills: { billId: string; invoiceIds: string[] }[] = []
  let kept = 0
  let undone = 0
  let billId = reservationId
  for (;;) {
    const rows = await ctx.tx
      .selectFrom('payments.payment')
      .select(['id', 'amountFils', 'invoiceId'])
      .where('checkId', '=', billId)
      .where('method', '=', 'deposit')
      .execute()
    if (rows.length === 0) return { bills, billId, kept, undone }
    const back = await ctx.tx
      .selectFrom('payments.refund')
      .select('amountFils')
      .where(
        'paymentId',
        'in',
        rows.map((r) => r.id),
      )
      .where('reason', '=', BROUGHT_BACK)
      .execute()
    kept += rows.reduce((sum, r) => sum + r.amountFils, 0)
    undone += back.reduce((sum, r) => sum + r.amountFils, 0)
    bills.push({ billId, invoiceIds: [...new Set(rows.flatMap((r) => (r.invoiceId ? [r.invoiceId] : [])))] })
    billId = await stableId(ctx, reservationId, 'fee-bill', String(kept))
  }
}

/** A party brought back was not a no-show after all: the fee is credited and its money is on the deposit again. */
export async function undoBookingFee(ctx: Ctx, reservationId: string): Promise<void> {
  await ctx.lock(`payments.booking:${reservationId}`)
  for (const { invoiceIds } of (await feeBills(ctx, reservationId)).bills) {
    for (const invoiceId of invoiceIds) {
      // Given back already by somebody: nothing is left to credit.
      const { left } = await getInvoice(ctx, invoiceId)
      if (Object.values(left).every((qty) => qty <= 0)) continue
      await creditInvoice(ctx, invoiceId, {
        refundId: await stableId(ctx, reservationId, 'undo-fee', invoiceId),
        reason: BROUGHT_BACK,
      })
    }
  }
}

/** Keeps the fee out of the deposits of a booking, with a tax invoice. Says what was kept. */
async function keepFee(
  ctx: Ctx,
  input: { reservationId: string; feeFils: number; vat: boolean; name: string },
): Promise<number> {
  // What was kept before, also if the fee's invoice was given back since: it is not taken a second time. Only a fee
  // undone by bringing the booking back can be taken again.
  const { billId, kept: ever, undone } = await feeBills(ctx, input.reservationId)
  const before = ever - undone
  if (before >= input.feeFils) return input.feeFils
  const held = (await heldFor(ctx, input.reservationId)).reverse()
  const parts: { paymentId: string; depositId: string; fils: number }[] = []
  let left = input.feeFils - before
  for (const deposit of held) {
    const fils = Math.min(left, deposit.leftFils)
    if (fils <= 0) continue
    const paymentId = await stableId(ctx, input.reservationId, 'fee', deposit.id, String(ever))
    parts.push({ paymentId, depositId: deposit.id, fils })
    left -= fils
  }
  const kept = input.feeFils - before - left
  if (kept === 0) return before
  const profile = await feeProfile(ctx, { channel: 'phone' })
  const taxed = input.vat && profile.vatBp > 0
  const invoice = await issueInvoice(ctx, {
    checkId: billId,
    orderId: null,
    orderNumber: null,
    channel: 'phone',
    // Not a visit: a guest who did not come must not count as having been.
    guestId: null,
    staffId: null,
    tableName: null,
    covers: null,
    buyer: null,
    feeProfile: {
      ...profile,
      vatBp: taxed ? profile.vatBp : 0,
      serviceChargeBp: 0,
      municipalityFeeBp: 0,
      priceBasis: 'all_inclusive',
    },
    lines: [
      {
        lineId: parts[0]?.paymentId as string,
        menuItemId: null,
        name: `No-show or late cancellation fee: ${input.name}`,
        nameAr: `رسوم عدم الحضور أو الإلغاء المتأخر: ${input.name}`,
        type: 'service',
        qty: 1_000,
        soldBy: 'portion',
        unitPriceFils: kept,
        options: [],
        grossFils: kept,
        discountFils: 0,
        amountFils: kept,
        vatCategory: taxed ? 'S' : 'O',
        chargeable: false,
      },
    ],
    payments: parts.map((p) => ({
      paymentId: p.paymentId,
      method: 'deposit',
      amountFils: p.fils,
      tipFils: 0,
    })),
  })
  for (const part of parts) {
    await bookMoney(
      ctx,
      {
        paymentId: part.paymentId,
        purpose: 'check',
        method: 'deposit',
        amountFils: part.fils,
        tipFils: 0,
        checkId: billId,
        guestId: null,
        staffId: null,
        shiftId: null,
        detail: input.name,
        valueAccountId: part.depositId,
      },
      { invoiceId: invoice.id },
    )
  }
  await ctx.audit('payments.fee_kept', {
    entity: 'reservation',
    entityId: input.reservationId,
    details: { amountFils: kept, name: input.name },
  })
  return before + kept
}

async function givenBack(ctx: Ctx, depositId: string): Promise<number> {
  const { fils } = await ctx.tx
    .selectFrom('payments.refund')
    .select(sql<number>`coalesce(sum(amount_fils), 0)::int`.as('fils'))
    .where('paymentId', '=', depositId)
    .executeTakeFirstOrThrow()
  return fils
}

/**
 * A booking that will not happen: the agreed fee is kept from its deposit and the rest goes back. What cannot be
 * done by itself is told to the staff.
 */
export async function settleBookingMoney(
  ctx: Ctx,
  input: { reservationId: string; feeFils: number; vat: boolean; name: string },
): Promise<void> {
  await ctx.lock(`payments.booking:${input.reservationId}`)
  const kept = input.feeFils > 0 ? await keepFee(ctx, input) : 0
  if (kept < input.feeFils) {
    await ctx.notify({
      kind: 'reservations.fee_not_collected',
      severity: 'warning',
      permission: 'payments.take',
      params: { name: input.name, amountFils: input.feeFils - kept },
      link: '/pos/deposits',
      dedupeKey: `reservations.fee:${input.reservationId}`,
    })
  }
  for (const deposit of await heldFor(ctx, input.reservationId)) {
    // A booking brought back can be cancelled again: what its fee gave back is a new return, not the first one again.
    const before = await givenBack(ctx, deposit.id)
    const requestId = await stableId(
      ctx,
      input.reservationId,
      'return',
      deposit.id,
      ...(before > 0 ? [String(before)] : []),
    )
    let returned = false
    try {
      returned = await returnOnlineDeposit(ctx, deposit.id, deposit.leftFils, {
        requestId,
        reason: 'Booking cancelled or not kept',
      })
    } catch (error) {
      // Nothing left the account: a person gives it back.
      if (!(error instanceof AppError)) throw error
    }
    if (!returned) {
      await ctx.notify({
        kind: 'reservations.deposit_to_return',
        severity: 'warning',
        permission: 'payments.refund',
        params: { name: input.name, amountFils: deposit.leftFils },
        link: '/pos/deposits',
        dedupeKey: `reservations.deposit_return:${deposit.id}`,
      })
    }
  }
}
