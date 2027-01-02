import type { Attempt, PaymentMethod, PayResult, PayView, TakePayment } from '@mubinflow/contracts'
import { foreignValueFils, roundToCoin } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { openDrawer, receiptAfterPayment } from '../../devices/index.ts'
import { balance, listValue, loyaltyFor, spend } from '../../guests/index.ts'
import { mayWorkAt } from '../../identity/index.ts'
import { chargeHouseAccount } from '../../ledger/index.ts'
import {
  applyPayment,
  assertMaySettle,
  type CheckForPayment,
  checkForPayment,
  isPractising,
} from '../../ordering/index.ts'
import {
  assertDepositAnswered,
  depositList,
  lockDeposit,
  openDeposits,
  orderDeposits,
  referencesOf,
} from './deposits.ts'
import { attemptViews } from './doubts.ts'
import { changeToHand } from './hand-over.ts'
import { findPayment, lockCheckMoney, payCheck, reservedFils, today } from './money.ts'
import { assertOfflineRoom, offlineCardLimit } from './offline-card.ts'
import { appliedReward } from './rewards.ts'
import { tillSettings } from './settings.ts'
import { myShift, requireShift } from './shift.ts'

async function foundCheck(ctx: Ctx, checkId: string): Promise<CheckForPayment> {
  const check = await checkForPayment(ctx, checkId)
  if (!check) throw notFound('Check')
  return check
}

/** Money is taken only for a bill that can be invoiced: after it, nothing could put it right at the till. */
export function assertInvoiceable(check: CheckForPayment): void {
  if (check.buyerAddressMissing) {
    throw invalid('buyer_address_needed', 'An invoice over AED 10,000 needs the buyer address')
  }
}

/** The check, when this much of it can be taken now. Call with the check's money locked. */
/** A tip is money owed to a person, so it names somebody who works here. */
export async function requireTipPerson(ctx: Ctx, userId: string | null | undefined): Promise<void> {
  if (userId && !(await mayWorkAt(ctx, userId, ctx.branch))) {
    throw invalid('tip_person', 'Choose somebody who works in this branch for the tip')
  }
}

export async function takable(ctx: Ctx, checkId: string, amountFils: number): Promise<CheckForPayment> {
  if (amountFils <= 0) throw invalid('bad_amount', 'The amount must be more than nothing')
  // Every payment of a real bill comes through here, and somebody practising takes none.
  if (await isPractising(ctx)) {
    throw conflict('practice_only', 'You are practising. Real orders cannot be changed')
  }
  const check = await foundCheck(ctx, checkId)
  if (check.status === 'paid') throw conflict('check_paid', 'This check is already paid')
  assertInvoiceable(check)
  await assertMaySettle(ctx, check.orderId)
  const free = check.openFils - (await reservedFils(ctx, checkId))
  // Cash rounded up to the coin may be a few fils more than is open.
  const { coinFils } = await tillSettings(ctx)
  const most = Math.max(free, free === check.openFils ? roundToCoin(free, coinFils).payable : free)
  if (amountFils > most) {
    if (amountFils <= check.openFils) {
      throw conflict('payment_in_progress', 'Somebody else is paying this bill right now', {
        openFils: free,
      })
    }
    throw conflict('overpayment', `Only ${check.openFils} fils are open on this check`, {
      openFils: check.openFils,
    })
  }
  return check
}

export async function payView(ctx: Ctx, checkId: string): Promise<PayView> {
  const check = await foundCheck(ctx, checkId)
  const reservedNow = check.status === 'paid' ? 0 : await reservedFils(ctx, checkId)
  const freeFils = Math.max(0, check.openFils - reservedNow)
  const own = check.practice ? [] : await orderDeposits(ctx, check.orderId)
  const heldFils = Math.min(
    freeFils,
    own.filter((d) => d.answer?.useOnBill !== false).reduce((sum, d) => sum + d.leftFils, 0),
  )
  const dueFils = freeFils - heldFils
  const { coinFils } = await tillSettings(ctx)
  const payments = await ctx.tx
    .selectFrom('payments.payment')
    .select(['id', 'method', 'amountFils', 'tipFils', 'takenAt', 'takenByName', 'detail'])
    .where('checkId', '=', checkId)
    .orderBy('takenAt')
    .execute()
  const references = await referencesOf(ctx, check.orderId)
  const deposits = (await depositList(ctx, await openDeposits(ctx), { ...check, references }))
    .filter((d) => d.matches || d.detail !== null || d.who !== null)
    .map((d) => {
      const held = own.find((o) => o.id === d.id)
      if (!held) return d
      return { ...d, own: true, setAside: held.answer?.useOnBill === false ? held.answer.choice : null }
    })
    .sort((a, b) => Number(b.own) - Number(a.own) || Number(b.matches) - Number(a.matches))
    .slice(0, 20)
  const held = check.guestId ? await listValue(ctx, check.guestId) : []
  const passes = held
    .filter((a) => a.kind === 'pass' && a.balance > 0)
    .map((a) => ({ accountId: a.id, usesLeft: a.balance, label: a.label }))
  const credit = check.guestId
    ? held
        .filter((a) => a.kind === 'store_credit' && a.balance > 0)
        .map((a) => ({ accountId: a.id, balanceFils: a.balance, label: a.label }))
    : []
  const loyalty = check.guestId ? await loyaltyFor(ctx, check.guestId) : null
  const pending: Attempt[] = await attemptViews(ctx, { checkId })
  return {
    checkId,
    practice: check.practice,
    buyer: check.buyer,
    buyerAddressMissing: check.buyerAddressMissing,
    orderId: check.orderId,
    orderNumber: check.orderNumber,
    checkNumber: check.checkNumber,
    tableNames: check.tableNames,
    status: check.status,
    reopened: check.reopened,
    lines: check.lines,
    totalFils: check.totalFils,
    totals: check.totals,
    openFils: check.openFils,
    reservedFils: reservedNow,
    freeFils,
    cashDueFils: freeFils === check.openFils ? roundToCoin(dueFils, coinFils).payable : dueFils,
    heldFils,
    waiterId: check.waiterId,
    payments: payments.map((p) => ({
      id: p.id,
      method: p.method as PaymentMethod,
      amountFils: p.amountFils,
      tipFils: p.tipFils,
      takenAt: p.takenAt,
      by: p.takenByName,
      detail: p.detail,
    })),
    pending,
    change: check.practice ? null : await changeToHand(ctx, checkId),
    // Nothing of a guest's is offered on a practice bill: it is all real.
    deposits: check.practice ? [] : deposits,
    passes: check.practice ? [] : passes,
    offlineCardFils: check.practice ? null : await offlineCardLimit(ctx),
    credit: check.practice ? [] : credit,
    loyalty:
      check.practice || !loyalty
        ? null
        : {
            points: loyalty.pointsOn || loyalty.points > 0 ? loyalty.points : null,
            rewards: loyalty.rewards
              .filter((r) => r.available)
              .map((r) => ({
                rewardId: r.rewardId,
                name: r.name,
                nameAr: r.nameAr,
                amountFils: r.amountFils,
              })),
            applied: await appliedReward(ctx, checkId),
          },
    invoiceId: check.invoiceId,
    invoiceNumber: check.invoiceNumber,
  }
}

type Input = TakePayment & { tipFils: number }

type MethodGuard = (ctx: Ctx, method: Input['method']) => Promise<void>
const methodGuards: MethodGuard[] = []

/** Lets another module close one of the till's ways of paying, when it offers its own in its place. */
export const guardTillMethod = (guard: MethodGuard) => {
  methodGuards.push(guard)
}

/** Where the money of a gift card, store credit or deposit comes from, taking it there. */
async function takeFromValue(ctx: Ctx, input: Input): Promise<string | null> {
  const whole = input.amountFils + input.tipFils
  if (input.method === 'deposit') {
    if (!input.depositId) throw invalid('deposit_required', 'Choose the deposit')
    if (input.tipFils) throw invalid('no_tip_from_deposit', 'A deposit cannot pay a tip')
    await lockDeposit(ctx, input.depositId)
    const [deposit] = await openDeposits(ctx, input.depositId)
    if (!deposit || deposit.leftFils < whole) {
      throw invalid('deposit_too_small', 'There is not enough left of this deposit')
    }
    return deposit.id
  }
  if (input.method !== 'gift_card' && input.method !== 'store_credit') return null
  const by = input.accountId ? { accountId: input.accountId } : input.code ? { code: input.code } : null
  if (!by) throw invalid('code_required', 'Enter the code')
  const account = await balance(ctx, by)
  if (account.kind !== input.method) throw invalid('wrong_kind', 'This code is for something else')
  await assertOfflineRoom(ctx, account.accountId, whole)
  await spend(ctx, { accountId: account.accountId, amount: whole, sourceId: input.paymentId })
  return account.accountId
}

/**
 * A practice bill: the order counts it as paid and that is all. No money is written down, no drawer expects cash, no
 * gift card, deposit or account is touched.
 */
async function practicePayment(ctx: Ctx, check: CheckForPayment, input: Input): Promise<PayResult> {
  const amountFils = Math.min(input.amountFils, check.openFils || input.amountFils)
  let roundingFils = 0
  let taken = amountFils
  if (input.method === 'cash') {
    const { payable, rounding } = roundToCoin(check.openFils, (await tillSettings(ctx)).coinFils)
    if (payable > 0 && (input.amountFils === check.openFils || input.amountFils === payable)) {
      taken = payable
      roundingFils = rounding
    }
  }
  const result = await applyPayment(
    ctx,
    check.checkId,
    { paymentId: input.paymentId, method: input.method, amountFils: taken, tipFils: input.tipFils },
    { roundingFils },
  )
  const tendered = input.method === 'cash' ? (input.tenderedFils ?? taken + input.tipFils) : null
  return {
    changeFils: tendered === null ? 0 : Math.max(0, tendered - taken - input.tipFils),
    openFils: result.openFils,
    invoiceId: null,
  }
}

/** What the notes of another currency are worth, at the owner's rate. */
async function foreignNotes(ctx: Ctx, notes: { currency: string; minor: number }) {
  const { currencies, coinFils } = await tillSettings(ctx)
  const rate = currencies.find((c) => c.code === notes.currency)
  if (!rate) throw invalid('currency_not_taken', 'This currency is not taken here')
  return { ...notes, fils: foreignValueFils(notes.minor, rate.rateMicros, coinFils) }
}

/**
 * The deposit held for the order comes off its bill before any other money, so that nobody is asked for it twice.
 * One that was set aside on this order is left alone.
 */
export async function applyHeldDeposits(ctx: Ctx, checkId: string): Promise<void> {
  const check = await checkForPayment(ctx, checkId)
  if (!check || check.practice || check.status === 'paid') return
  const held = (await orderDeposits(ctx, check.orderId)).filter((d) => d.answer?.useOnBill !== false)
  let free = check.openFils - (await reservedFils(ctx, checkId))
  for (const deposit of held) {
    const amountFils = Math.min(free, deposit.leftFils)
    if (amountFils <= 0) return
    await lockDeposit(ctx, deposit.id)
    const shift = await myShift(ctx)
    const { orderClosed } = await payCheck(ctx, {
      paymentId: ctx.newId(),
      purpose: 'check',
      method: 'deposit',
      amountFils,
      tipFils: 0,
      checkId,
      guestId: check.guestId,
      staffId: check.waiterId ?? (ctx.actor.kind === 'user' ? ctx.actor.id : null),
      shiftId: shift?.id ?? null,
      valueAccountId: deposit.id,
    })
    free -= amountFils
    if (orderClosed) await assertDepositAnswered(ctx, check.orderId)
  }
}

/** Takes money for a bill. Sent again with the same payment id, it answers the same and takes nothing. */
export async function takePayment(ctx: Ctx, checkId: string, input: Input): Promise<PayResult> {
  await lockCheckMoney(ctx, checkId)
  const seen = await foundCheck(ctx, checkId)
  if (seen.practice) return practicePayment(ctx, seen, input)
  const before = await findPayment(ctx, input.paymentId)
  if (before) {
    if (before.checkId !== checkId || before.method !== input.method) {
      throw conflict('payment_reused', 'This payment number was used for something else')
    }
    const check = await foundCheck(ctx, checkId)
    return {
      changeFils: Math.max(0, (before.tenderedFils ?? 0) - before.amountFils - before.tipFils),
      openFils: check.openFils,
      invoiceId: check.invoiceId,
    }
  }
  for (const guard of methodGuards) await guard(ctx, input.method)
  if (input.method !== 'deposit') await applyHeldDeposits(ctx, checkId)
  const check = await takable(ctx, checkId, input.amountFils)
  await requireTipPerson(ctx, input.tipFor)
  const cash = input.method === 'cash'
  const shift = cash ? await requireShift(ctx) : await myShift(ctx)

  let amountFils = input.amountFils
  let roundingFils = 0
  if (cash) {
    const { coinFils } = await tillSettings(ctx)
    const { payable, rounding } = roundToCoin(check.openFils, coinFils)
    // Paying all that is left in cash: to the nearest coin, and the difference is on the invoice.
    if (payable > 0 && (amountFils === check.openFils || amountFils === payable)) {
      const free = check.openFils - (await reservedFils(ctx, checkId))
      if (free === check.openFils) {
        amountFils = payable
        roundingFils = rounding
      }
    }
  }
  const due = amountFils + input.tipFils
  const foreign = cash && input.foreign ? await foreignNotes(ctx, input.foreign) : null
  const tenderedFils = cash ? (foreign?.fils ?? input.tenderedFils ?? due) : null
  if (tenderedFils !== null && tenderedFils < due) {
    throw invalid('not_enough_cash', 'The cash handed over is less than the amount')
  }
  // Money the till never sees needs somebody who may give credit.
  if (['room_charge', 'house_account', 'staff_meal', 'owner', 'bank_transfer'].includes(input.method)) {
    await ctx.allow('payments.on_account')
    if (!input.detail) throw invalid('detail_required', 'Say whose it is')
  }
  const valueAccountId = await takeFromValue(ctx, input)
  // The ledger refuses a bill the account may not take, before anything is written.
  if (input.method === 'house_account') {
    // A bill nobody can be billed for is money lost: a name typed at the till is not an account.
    if (!input.accountId) throw invalid('account_required', 'Choose the account')
    await chargeHouseAccount(ctx, {
      accountId: input.accountId,
      personId: input.personId,
      paymentId: input.paymentId,
      amountFils: amountFils + input.tipFils,
      number: String(check.orderNumber),
      date: await today(ctx),
    })
  }
  const { orderClosed } = await payCheck(
    ctx,
    {
      paymentId: input.paymentId,
      purpose: 'check',
      method: input.method,
      amountFils,
      tipFils: input.tipFils,
      tenderedFils,
      checkId,
      guestId: check.guestId,
      staffId: input.tipFor ?? check.waiterId ?? ctx.actor.id,
      shiftId: shift?.id ?? null,
      detail: foreign ? `${foreign.currency} ${(foreign.minor / 100).toFixed(2)}` : (input.detail ?? null),
      valueAccountId,
      foreign,
    },
    { roundingFils },
  )
  // More was held than the bill needed: the rest has to be answered for before the order closes.
  if (orderClosed) await assertDepositAnswered(ctx, check.orderId)
  await ctx.audit('payments.taken', {
    entity: 'payment',
    entityId: input.paymentId,
    details: {
      method: input.method,
      amountFils,
      tipFils: input.tipFils,
      number: check.orderNumber,
    },
  })
  const after = await foundCheck(ctx, checkId)
  // The drawer for the cash and, once the bill is paid, its receipt. Nothing happens where none is set up.
  if (cash) await openDrawer(ctx, { reason: 'cash_sale', key: input.paymentId })
  if (after.invoiceId) await receiptAfterPayment(ctx, { invoiceId: after.invoiceId })
  return {
    changeFils: tenderedFils === null ? 0 : tenderedFils - due,
    openFils: after.openFils,
    invoiceId: after.invoiceId,
  }
}
