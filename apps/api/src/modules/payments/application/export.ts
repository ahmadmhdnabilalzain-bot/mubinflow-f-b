import type { Ctx } from '../../../platform/context.ts'
import { expectedCash, type ShiftRow } from './shift.ts'

export interface BillRefund {
  refundId: string
  branchId: string
  businessDay: string
  method: string
  amountFils: number
  tipFils: number
}

/** Money given back for bills, for modules that keep figures worked out from it. */
export async function billRefundsFor(
  ctx: Ctx,
  filter: { ids?: string[]; days?: { from: string; to: string } },
): Promise<BillRefund[]> {
  if (filter.ids && filter.ids.length === 0) return []
  let query = ctx.tx
    .selectFrom('payments.refund')
    .select(['id as refundId', 'branchId', 'businessDay', 'method', 'amountFils', 'tipFils'])
    .where('purpose', '=', 'check')
  if (filter.ids) query = query.where('id', 'in', filter.ids)
  if (filter.days)
    query = query.where('businessDay', '>=', filter.days.from).where('businessDay', '<=', filter.days.to)
  return query.execute()
}

export interface AddedTip {
  paymentId: string
  branchId: string
  businessDay: string
  method: string
  tipFils: number
}

/** Tips keyed in after the sale, for modules that keep figures worked out from it. */
export async function addedTipsFor(
  ctx: Ctx,
  filter: { ids?: string[]; days?: { from: string; to: string } },
): Promise<AddedTip[]> {
  if (filter.ids && filter.ids.length === 0) return []
  let query = ctx.tx
    .selectFrom('payments.payment')
    .select(['id as paymentId', 'branchId', 'businessDay', 'method', 'tipFils'])
    .where('tipsPaymentId', 'is not', null)
  if (filter.ids) query = query.where('id', 'in', filter.ids)
  if (filter.days)
    query = query.where('businessDay', '>=', filter.days.from).where('businessDay', '<=', filter.days.to)
  return query.execute()
}

/** The drawers open now in this branch, and what each should hold. */
export async function openDrawers(
  ctx: Ctx,
): Promise<{ name: string; person: string; expectedFils: number }[]> {
  const shifts: ShiftRow[] = await ctx.tx
    .selectFrom('payments.shift')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .orderBy('drawer')
    .execute()
  const drawers: { name: string; person: string; expectedFils: number }[] = []
  for (const shift of shifts) {
    drawers.push({ name: shift.drawer, person: shift.userName, expectedFils: await expectedCash(ctx, shift) })
  }
  return drawers
}

/** Money taken in this branch on some business days, for other software. */
export const paymentsOfDays = (ctx: Ctx, from: string, to: string) =>
  ctx.tx
    .selectFrom('payments.payment')
    .select(['id', 'businessDay', 'takenAt', 'method', 'purpose', 'amountFils', 'tipFils', 'orderId'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', from)
    .where('businessDay', '<=', to)
    .orderBy('takenAt')
    .orderBy('id')
    .limit(5000)
    .execute()
