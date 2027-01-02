import type { Ctx } from '../../../platform/context.ts'
import { myShift } from './shift.ts'

/**
 * What the person at the till still has to put into a guest's hand, read from what was recorded: the till may never
 * have heard the answer. It is theirs while their shift is open and they have not gone on to take other money.
 */

const wentOn = async (ctx: Ctx, shiftId: string, after: string, checkId: string): Promise<boolean> => {
  const later = await ctx.tx
    .selectFrom('payments.payment')
    .select('id')
    .where('shiftId', '=', shiftId)
    .where('takenAt', '>', after)
    .where((eb) => eb.or([eb('checkId', 'is', null), eb('checkId', '!=', checkId)]))
    .executeTakeFirst()
  return later !== undefined
}

/** The change of the last cash taken for this bill. */
export async function changeToHand(ctx: Ctx, checkId: string) {
  const shift = await myShift(ctx)
  if (!shift) return null
  const last = await ctx.tx
    .selectFrom('payments.payment')
    .select(['id', 'amountFils', 'tipFils', 'tenderedFils', 'takenAt'])
    .where('checkId', '=', checkId)
    .where('shiftId', '=', shift.id)
    .where('method', '=', 'cash')
    .orderBy('takenAt', 'desc')
    .executeTakeFirst()
  if (!last) return null
  const fils = (last.tenderedFils ?? 0) - last.amountFils - last.tipFils
  if (fils <= 0 || (await wentOn(ctx, shift.id, last.takenAt, checkId))) return null
  return { paymentId: last.id, fils }
}

/** The cash of the last refund of this bill. */
export async function refundToHand(ctx: Ctx, checkId: string) {
  const shift = await myShift(ctx)
  if (!shift) return null
  const cash = await ctx.tx
    .selectFrom('payments.refund')
    .innerJoin('payments.payment', 'payments.payment.id', 'payments.refund.paymentId')
    .select([
      'payments.refund.requestId',
      'payments.refund.amountFils',
      'payments.refund.tipFils',
      'payments.refund.roundingFils',
      'payments.refund.at',
    ])
    .where('payments.payment.checkId', '=', checkId)
    .where('payments.refund.shiftId', '=', shift.id)
    .where('payments.refund.method', '=', 'cash')
    .orderBy('payments.refund.at', 'desc')
    .execute()
  const [last] = cash
  if (!last || (await wentOn(ctx, shift.id, last.at, checkId))) return null
  const cashFils = cash
    .filter((r) => r.requestId === last.requestId)
    .reduce((sum, r) => sum + r.amountFils + r.tipFils + r.roundingFils, 0)
  return { requestId: last.requestId, cashFils }
}
