import type { Ctx } from '../../../platform/context.ts'
import { connectedScreens } from '../../identity/index.ts'
import { lateTickets, openOrders } from '../../ordering/index.ts'
import { venuesSeen } from '../../sync/index.ts'
import { alertRule, raise } from './alerts.ts'
import { stableId } from './ids.ts'
import { tradingDay } from './signals.ts'

/** What has to be looked for, because nothing announces it: slow kitchens and silent machines. */

const minutesSince = (ctx: Ctx, at: string) => Math.floor((ctx.now.getTime() - Date.parse(at)) / 60_000)

/** A till or kitchen screen says it is there. */
export async function heartbeat(ctx: Ctx): Promise<void> {
  const deviceId = ctx.actor.deviceId
  if (!deviceId) return
  const seenAt = ctx.now.toISOString()
  await ctx.lock(`insights.screen:${deviceId}`)
  await ctx.tx
    .insertInto('insights.screenSeen')
    .values({
      id: stableId(ctx.companyId, 'screen', deviceId),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      deviceId,
      seenAt,
    })
    .onConflict((c) => c.columns(['companyId', 'deviceId']).doUpdateSet({ seenAt, branchId: ctx.branch }))
    .execute()
}

export async function watchKitchen(ctx: Ctx): Promise<void> {
  const rule = await alertRule(ctx, 'late_orders')
  const late = await lateTickets(ctx, rule.threshold ?? 0)
  if (late.length === 0) return
  // Once an hour at most: one busy evening is one message, not one per ticket.
  await raise(ctx, rule, {
    branchId: ctx.branch,
    once: `${ctx.branch}:${ctx.now.toISOString().slice(0, 13)}`,
    params: { count: late.length },
  })
}

/** A screen that was in use today and went silent while guests are still waiting for their bills. */
export async function watchScreens(ctx: Ctx): Promise<void> {
  const rule = await alertRule(ctx, 'device_offline')
  if (!rule.enabled || (await openOrders(ctx)).orders === 0) return
  const day = await tradingDay(ctx, ctx.branch)
  const screens = new Map((await connectedScreens(ctx)).map((s) => [s.id, s]))
  const seen = await ctx.tx
    .selectFrom('insights.screenSeen')
    .select(['deviceId', 'seenAt'])
    .where('branchId', '=', ctx.branch)
    .execute()
  for (const { deviceId, seenAt } of seen) {
    const silent = minutesSince(ctx, seenAt)
    const screen = screens.get(deviceId)
    if (!screen || silent < (rule.threshold ?? 30) || silent > 12 * 60) continue
    await raise(ctx, rule, {
      branchId: ctx.branch,
      once: `${deviceId}:${day}`,
      params: { name: screen.name, minutes: silent },
    })
  }
}

/** Only the cloud can tell that a venue's server stopped calling. */
export async function watchServers(ctx: Ctx): Promise<void> {
  const rule = await alertRule(ctx, 'server_offline')
  if (!rule.enabled) return
  for (const server of await venuesSeen(ctx)) {
    const silent = minutesSince(ctx, server.lastSeenAt)
    if (silent < (rule.threshold ?? 15)) continue
    await raise(ctx, rule, {
      branchId: server.branchId,
      once: `${server.branchId}:${server.lastSeenAt}`,
      params: { name: server.name, minutes: silent },
    })
  }
}
