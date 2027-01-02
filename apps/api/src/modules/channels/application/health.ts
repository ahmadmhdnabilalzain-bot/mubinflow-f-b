import type { HealthCheck } from '@mubinflow/contracts'
import { AppRules } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { followsCloud } from '../../../platform/responsibility.ts'

/** What the health page says about delivery apps: orders nobody answered, and whether apps can reach the venue. */
export async function deliveryHealth(ctx: Ctx, cloudAway: () => Promise<boolean>): Promise<HealthCheck[]> {
  const apps = await ctx.tx
    .selectFrom('channels.app')
    .select(['id', 'name', 'mode', 'rules'])
    .where('archivedAt', 'is', null)
    .orderBy('name')
    .execute()
  if (apps.length === 0) return []
  const waiting = await ctx.tx
    .selectFrom('channels.appOrder')
    .select(['appId', 'placedAt'])
    .where('state', '=', 'waiting')
    .execute()
  const late = waiting.filter((order) => {
    const app = apps.find((a) => a.id === order.appId)
    if (!app) return false
    const minutes = AppRules.parse(app.rules).alertAfterMinutes
    return ctx.now.getTime() - Date.parse(order.placedAt) >= minutes * 60_000
  })
  const line = (level: HealthCheck['level'], code: string, params: HealthCheck['params'] = {}) => [
    { key: 'delivery', level, code, params },
  ]
  if (late.length > 0) return line('bad', 'unanswered', { count: late.length })
  const connected = apps.filter((a) => a.mode !== 'by_hand')
  if (connected.length > 0 && (await followsCloud(ctx.services, ctx.tx)) && (await cloudAway())) {
    return line('warn', 'cannot_reach', { names: connected.map((a) => a.name).join(', ') })
  }
  return line('ok', connected.length > 0 ? 'connected' : 'by_hand', { count: apps.length })
}
