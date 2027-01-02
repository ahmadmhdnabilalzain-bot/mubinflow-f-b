import type { Ctx } from '../../../platform/context.ts'

/** When an order last arrived by itself from a connected app, if one has. */
export async function lastAppOrder(ctx: Ctx): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('channels.appOrder')
    .innerJoin('channels.app', 'channels.app.id', 'channels.appOrder.appId')
    .select('channels.appOrder.createdAt')
    .where('channels.appOrder.branchId', '=', ctx.branch)
    .where('channels.appOrder.source', '=', 'app')
    .where('channels.app.mode', '=', 'connected')
    .orderBy('channels.appOrder.createdAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row?.createdAt ?? null
}

/** When a courier company's rider last delivered an order, if one has. */
export async function lastCourierDelivery(ctx: Ctx): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('channels.courierJob')
    .innerJoin('channels.courier', 'channels.courier.id', 'channels.courierJob.courierId')
    .select('channels.courierJob.closedAt')
    .where('channels.courierJob.branchId', '=', ctx.branch)
    .where('channels.courierJob.state', '=', 'delivered')
    .where('channels.courier.provider', '!=', 'practice')
    .orderBy('channels.courierJob.closedAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row?.closedAt ?? null
}
