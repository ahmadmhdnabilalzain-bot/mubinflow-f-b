import type { Ctx } from '../../../platform/context.ts'

/** Tips that reached the company by card or online, for each of these orders. Cash tips stay with whoever took them. */
export async function tipsOfOrders(ctx: Ctx, orderIds: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (orderIds.length === 0) return out
  const rows = await ctx.tx
    .selectFrom('payments.payment')
    .select(['orderId', 'tipFils'])
    .where('orderId', 'in', orderIds)
    .where('method', '<>', 'cash')
    .where('tipFils', '>', 0)
    .execute()
  for (const row of rows) out.set(row.orderId as string, (out.get(row.orderId as string) ?? 0) + row.tipFils)
  return out
}
