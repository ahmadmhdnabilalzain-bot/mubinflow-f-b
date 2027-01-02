import type { Ctx } from '../../../platform/context.ts'
import { orderProgress } from '../../ordering/index.ts'
import { finish } from './orders.ts'
import { account } from './shared.ts'

/** An order nobody pressed anything on is taken to have left. Long enough for the slowest kitchen. */
const STRAGGLER_HOURS = 3

/** Once a minute on the server in charge of a branch. */
export async function watchOrders(ctx: Ctx): Promise<void> {
  const rows = await ctx.tx
    .selectFrom('channels.appOrder')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('state', 'in', ['waiting', 'accepted'])
    .forUpdate()
    .execute()
  for (const row of rows) {
    const app = await account(ctx, row.appId)
    const age = ctx.now.getTime() - Date.parse(row.placedAt)
    if (row.state === 'waiting') {
      if (age < app.rules.alertAfterMinutes * 60_000) continue
      // Twice as long without an answer: by message too, for whoever is not looking at a screen.
      if (age >= 2 * app.rules.alertAfterMinutes * 60_000) {
        await ctx.notify({
          kind: 'channels.order_escalated',
          severity: 'critical',
          permission: 'channels.manage',
          params: { app: app.name, code: row.code },
          link: '/delivery-apps',
          dedupeKey: `channels.escalated:${row.id}`,
        })
      }
      await ctx.notify({
        kind: 'channels.order_unanswered',
        severity: 'critical',
        permission: 'channels.manage',
        params: { app: app.name, code: row.code },
        link: '/delivery-apps',
        dedupeKey: `channels.unanswered:${row.id}`,
      })
    } else if (row.orderId) {
      const progress = await orderProgress(ctx, row.orderId)
      // Ready without an event having said so, or long forgotten: the sale is still a sale.
      if (progress?.ready || age > STRAGGLER_HOURS * 3600_000) await finish(ctx, app, row.id, 'ready')
    }
  }
}
