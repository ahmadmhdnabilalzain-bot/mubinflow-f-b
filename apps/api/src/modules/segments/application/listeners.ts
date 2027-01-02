import type { Ctx } from '../../../platform/context.ts'

/** Every check of an order is settled: what was sold through a pack is paid, also when the bill was split. */
export async function onOrderPaid(ctx: Ctx, orderId: string): Promise<void> {
  await ctx.tx
    .updateTable('segments.spotBooking')
    .set({ paid: true })
    .where('orderId', '=', orderId)
    .execute()
  await ctx.tx
    .updateTable('segments.cakeOrder')
    .set({ status: 'collected' })
    .where('orderId', '=', orderId)
    .execute()
  await ctx.live('segments', { id: orderId })
}

/** The bill was called off at the till: the sunbed is free again, and the cake waits to be collected. */
export async function onOrderCancelled(ctx: Ctx, orderId: string): Promise<void> {
  await ctx.tx
    .updateTable('segments.spotBooking')
    .set({ status: 'cancelled' })
    .where('orderId', '=', orderId)
    .where('paid', '=', false)
    .execute()
  await ctx.tx
    .updateTable('segments.cakeOrder')
    .set({ orderId: null, checkId: null })
    .where('orderId', '=', orderId)
    .where('status', 'in', ['ordered', 'ready'])
    .execute()
  await ctx.live('segments', { id: orderId })
}
