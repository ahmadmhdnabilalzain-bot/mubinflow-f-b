import type { Unsent, UnsentInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'

/** A device says how many items it holds for an order and has not sent. None: the note goes. */
export async function noteUnsent(ctx: Ctx, orderId: string, input: UnsentInput): Promise<void> {
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('status')
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!order) throw notFound('Order')

  if (input.items === 0 || order.status !== 'open') {
    const gone = await ctx.tx
      .deleteFrom('ordering.unsentBasket')
      .where('orderId', '=', orderId)
      .where('holder', '=', input.holder)
      .returning('id')
      .executeTakeFirst()
    if (gone) await ctx.live('ordering', { id: orderId })
    return
  }
  const values = { holderName: ctx.actor.name, items: input.items, notedAt: ctx.now.toISOString() }
  await ctx.tx
    .insertInto('ordering.unsentBasket')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId,
      holder: input.holder,
      ...values,
    })
    .onConflict((c) => c.columns(['orderId', 'holder']).doUpdateSet(values))
    .execute()
  await ctx.live('ordering', { id: orderId })
}

/** What devices hold for these orders, by order. */
export async function unsentOf(ctx: Ctx, orderIds: readonly string[]): Promise<Map<string, Unsent[]>> {
  const rows = orderIds.length
    ? await ctx.tx
        .selectFrom('ordering.unsentBasket')
        .selectAll()
        .where('orderId', 'in', orderIds)
        .orderBy('notedAt')
        .execute()
    : []
  const byOrder = new Map<string, Unsent[]>()
  for (const r of rows) {
    const list = byOrder.get(r.orderId) ?? []
    list.push({ holder: r.holder, by: r.holderName, items: r.items, at: r.notedAt })
    byOrder.set(r.orderId, list)
  }
  return byOrder
}
