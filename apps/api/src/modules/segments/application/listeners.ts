import type { Ctx } from '../../../platform/context.ts'

/** A bill was paid in full: what was sold through a pack is marked paid. */
export async function onCheckClosed(ctx: Ctx, event: { orderId: string; checkId: string }): Promise<void> {
  await ctx.tx
    .updateTable('segments.spotBooking')
    .set({ paid: true })
    .where('checkId', '=', event.checkId)
    .execute()
  await ctx.tx
    .updateTable('segments.cakeOrder')
    .set({ status: 'collected' })
    .where('checkId', '=', event.checkId)
    .execute()
  await ctx.live('segments', { id: event.orderId })
}
