import type { PaymentMethod } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { checkForPayment } from '../../ordering/index.ts'
import { lockDeposit, openDeposits } from './deposits.ts'
import { bookMoney, findPayment, lockCheckMoney, payCheck } from './money.ts'
import { takable } from './pay.ts'
import { saveReceipt } from './receipts.ts'
import { myShift, requireShift } from './shift.ts'

export interface AccountPayment {
  /** The same id again takes nothing. */
  paymentId: string
  /** Money the till does not handle: it is owed by an account, such as a hotel or an employer. */
  method: Extract<PaymentMethod, 'room_charge' | 'house_account' | 'store_credit'>
  amountFils: number
  tipFils: number
  detail: string
}

/**
 * Pays a bill, or part of it, from an account another module keeps. That module decides who may do it and keeps the
 * account's balance, in the same transaction.
 */
export async function payFromAccount(
  ctx: Ctx,
  checkId: string,
  input: AccountPayment,
): Promise<{ openFils: number; invoiceId: string | null; repeated: boolean }> {
  await lockCheckMoney(ctx, checkId)
  const before = await findPayment(ctx, input.paymentId)
  if (before) {
    if (before.checkId !== checkId || before.method !== input.method) {
      throw conflict('payment_reused', 'This payment number was used for something else')
    }
    const check = await checkForPayment(ctx, checkId)
    return { openFils: check?.openFils ?? 0, invoiceId: check?.invoiceId ?? null, repeated: true }
  }
  const check = await takable(ctx, checkId, input.amountFils)
  const shift = await myShift(ctx)
  const result = await payCheck(ctx, {
    ...input,
    purpose: 'check',
    checkId,
    guestId: check.guestId,
    staffId: check.waiterId ?? ctx.actor.id,
    shiftId: shift?.id ?? null,
  })
  return { openFils: result.openFils, invoiceId: result.invoiceId, repeated: false }
}

/**
 * Money for an account another module keeps, before or after anything was sold from it: a top-up of a prepaid plan
 * (owed to the holder until used) or an employer paying its monthly bill (clears what it owed).
 */
export async function receiveForAccount(
  ctx: Ctx,
  input: {
    paymentId: string
    purpose: 'store_credit' | 'house_account'
    method: 'cash' | 'card' | 'bank_transfer'
    amountFils: number
    referenceId: string
    detail: string
  },
): Promise<void> {
  await lockCheckMoney(ctx, input.paymentId)
  const before = await findPayment(ctx, input.paymentId)
  if (before) {
    if (before.purpose !== input.purpose || before.amountFils !== input.amountFils) {
      throw conflict('payment_reused', 'This payment number was used for something else')
    }
    return
  }
  const shift = input.method === 'cash' ? await requireShift(ctx) : await myShift(ctx)
  await bookMoney(ctx, {
    ...input,
    tipFils: 0,
    guestId: null,
    staffId: ctx.actor.id,
    shiftId: shift?.id ?? null,
  })
}

export interface ReceivedMoney {
  paymentId: string
  method: Extract<PaymentMethod, 'cash' | 'card' | 'bank_transfer' | 'deposit'>
  /** With method deposit: the money already held that pays this. */
  depositId?: string
  amountFils: number
  detail: string
  /** What the money belongs to. Refunds of the invoice look for the money here. */
  referenceId: string
  guestId: string | null
  /** The invoice issued for this money in the same transaction. */
  invoiceId: string
}

/**
 * Money for an invoice that is not a bill of an order, such as a part of a catering event. Cash goes into the
 * person's open drawer. The caller issues the invoice, with the same payment id, and decides who may do this.
 */
export async function receivePayment(ctx: Ctx, input: ReceivedMoney): Promise<void> {
  if (await findPayment(ctx, input.paymentId)) return
  const shift = input.method === 'cash' ? await requireShift(ctx) : await myShift(ctx)
  const { invoiceId, referenceId, depositId, ...money } = input
  if (money.method === 'deposit') {
    if (!depositId) throw invalid('deposit_required', 'Choose the deposit')
    await lockDeposit(ctx, depositId)
    const [deposit] = await openDeposits(ctx, depositId)
    if (!deposit || deposit.leftFils < money.amountFils) {
      throw invalid('deposit_too_small', 'There is not enough left of this deposit')
    }
  }
  await bookMoney(
    ctx,
    {
      ...money,
      purpose: 'check',
      tipFils: 0,
      checkId: referenceId,
      staffId: ctx.actor.id,
      shiftId: shift?.id ?? null,
      ...(depositId ? { valueAccountId: depositId } : {}),
    },
    { invoiceId },
  )
  await saveReceipt(ctx, referenceId, invoiceId)
}
