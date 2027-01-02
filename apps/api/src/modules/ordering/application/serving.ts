import type { Channel, ServeKind, ServeReason } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { mayServe } from '../../compliance/index.ts'
import type { OrderRow } from './state.ts'

const WHY: Record<ServeReason, string> = {
  emirate_ban: 'Alcohol and shisha may not be sold in this emirate',
  not_licensed: 'The branch has no licence to sell this',
  licence_expired: 'The licence to sell this has run out',
  outside_hours: 'This may not be sold at this hour',
  dry_day: 'No alcohol may be sold today',
  not_in_delivery: 'This may only be sold at the table',
}

/**
 * The law on alcohol and shisha: licence, hours, dry days, and only on the premises. Asked when something is added, so the
 * waiter and the guest hear it at once, and again when it is sent, because an hour may have passed. Nobody can wave it
 * through.
 */
export async function checkServing(
  ctx: Ctx,
  order: Pick<OrderRow, 'dueAt'>,
  channel: string,
  lines: readonly { name: string; containsAlcohol?: boolean; itemType: string; prepArea: string }[],
): Promise<void> {
  const of: Record<ServeKind, (line: (typeof lines)[number]) => boolean> = {
    alcohol: (l) => l.containsAlcohol === true || l.itemType === 'alcohol',
    shisha: (l) => l.itemType === 'shisha' || l.prepArea === 'shisha',
  }
  for (const kind of ['alcohol', 'shisha'] as const) {
    const names = lines.filter(of[kind]).map((l) => l.name)
    if (names.length === 0) continue
    const at = order.dueAt ? new Date(Math.max(Date.parse(order.dueAt), ctx.now.getTime())) : ctx.now
    const { allowed, reason } = await mayServe(ctx, { kind, at, channel: channel as Channel })
    if (!allowed && reason) throw conflict(`serve_${reason}`, WHY[reason], { kind, names })
  }
}
