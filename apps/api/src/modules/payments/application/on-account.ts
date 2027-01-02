import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { checkForPayment } from '../../ordering/index.ts'
import { bookMoney, findPayment, lockCheckMoney, payCheck } from './money.ts'
import { myShift, requireShift } from './shift.ts'

/**
 * Money a guest still owes, for other modules. The bill is invoiced in full and the part nobody paid is booked as
 * owed by a customer. The caller checks who may do this.
 */
export async function chargeToAccount(
  ctx: Ctx,
  checkId: string,
  input: { paymentId: string; amountFils: number; detail: string },
): Promise<{ invoiceId: string | null }> {
  await lockCheckMoney(ctx, checkId)
  const check = await checkForPayment(ctx, checkId)
  if (!check) throw notFound('Check')
  const { invoiceId } = await payCheck(ctx, {
    paymentId: input.paymentId,
    purpose: 'check',
    method: 'house_account',
    amountFils: input.amountFils,
    tipFils: 0,
    checkId,
    guestId: check.guestId,
    staffId: check.waiterId,
    shiftId: null,
    detail: input.detail,
  })
  return { invoiceId }
}

/** What was owed is paid. Cash goes into the drawer of the person's own shift. The same payment id counts once. */
export async function receiveOnAccount(
  ctx: Ctx,
  input: {
    paymentId: string
    method: 'cash' | 'card'
    amountFils: number
    referenceId: string
    detail: string
  },
): Promise<void> {
  if (await findPayment(ctx, input.paymentId)) return
  const shift = input.method === 'cash' ? await requireShift(ctx) : await myShift(ctx)
  await bookMoney(ctx, {
    ...input,
    purpose: 'house_account',
    tipFils: 0,
    guestId: null,
    staffId: null,
    shiftId: shift?.id ?? null,
  })
}
