import type { Ctx } from '../../../platform/context.ts'
import { overdue } from '../domain/waiting.ts'
import { readSettings } from './settings.ts'
import { tableNames } from './shared.ts'

/** Whether the kitchen moves its tickets on: one was made ready here in the last days. */
export async function screenInUse(ctx: Ctx): Promise<boolean> {
  const bumped = await ctx.tx
    .selectFrom('ordering.ticket')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('readyAt', '>', new Date(ctx.now.getTime() - 3 * 86_400_000).toISOString())
    .limit(1)
    .executeTakeFirst()
  return bumped !== undefined
}

/** Runs every minute: tells the floor once about each table that has waited too long. */
export async function alertWaitingTables(ctx: Ctx): Promise<void> {
  const settings = await readSettings(ctx)
  if (settings.serveWaitMinutes === 0 && settings.billWaitMinutes === 0) return
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder as o')
    .innerJoin('ordering.orderTable as x', 'x.orderId', 'o.id')
    .select(['o.id', 'o.number', 'o.billAskedAt', 'x.tableId'])
    .where('o.branchId', '=', ctx.branch)
    .where('o.status', '=', 'open')
    .where('o.practice', '=', false)
    .where('x.releasedAt', 'is', null)
    .execute()
  if (orders.length === 0) return
  const tickets = await ctx.tx
    .selectFrom('ordering.ticket')
    .select(['id', 'orderId', 'state', 'firedAt'])
    .where(
      'orderId',
      'in',
      orders.map((o) => o.id),
    )
    .execute()
  const limits = { ...settings, screenInUse: await screenInUse(ctx) }
  const names = await tableNames(ctx)
  for (const [orderId, seats] of Map.groupBy(orders, (o) => o.id)) {
    const order = seats[0]
    if (!order) continue
    const found = overdue(order, tickets, ctx.now, limits)
    if (!found) continue
    await ctx.notify({
      kind: `ordering.table_waiting_${found.waiting}`,
      severity: 'warning',
      permission: 'ordering.take_orders',
      params: {
        table: names(seats.map((s) => s.tableId)).join(' + '),
        number: order.number,
        minutes: found.minutes,
      },
      link: `/pos/order/${orderId}`,
      dedupeKey: `ordering.waiting_${found.waiting}:${found.key}`,
    })
  }
}
