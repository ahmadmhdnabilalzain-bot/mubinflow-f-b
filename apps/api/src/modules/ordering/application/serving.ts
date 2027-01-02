import type { Channel, ServeKind, ServeReason } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { alcoholOnlyInLicensedArea, mayServe, ramadanStop } from '../../compliance/index.ts'
import { tablesOutsideLicence } from '../../floor/index.ts'
import { getBranch } from '../../identity/index.ts'
import { underAlcoholAge } from '../../people/index.ts'
import { tableIdsOf } from './shared.ts'
import type { OrderRow } from './state.ts'

const RAMADAN = {
  ramadan_dine_in: 'No dine-in at this hour in Ramadan',
  ramadan_permit: 'Takeaway at this hour in Ramadan needs the daytime permit',
}

const WHY: Record<ServeReason, string> = {
  emirate_ban: 'Alcohol and shisha may not be sold in this emirate',
  not_licensed: 'The branch has no licence to sell this',
  licence_missing: 'Record the alcohol licence under Compliance before selling alcohol',
  licence_expired: 'The licence to sell this has run out',
  outside_hours: 'This may not be sold at this hour',
  dry_day: 'No alcohol may be sold today',
  not_in_delivery: 'This may only be sold at the table',
  not_self_order: 'Please ask a member of staff for this',
  no_food: 'Alcohol is sold only while food is served',
}

/**
 * The law on alcohol and shisha: licence, hours, dry days, and only on the premises. Asked when something is added, so the
 * waiter and the guest hear it at once, and again when it is sent, because an hour may have passed. Nobody can wave it
 * through.
 */
export async function checkServing(
  ctx: Ctx,
  order: Pick<OrderRow, 'id' | 'dueAt'>,
  channel: string,
  lines: readonly { name: string; containsAlcohol?: boolean; itemType: string; prepArea: string }[],
): Promise<void> {
  const of: Record<ServeKind, (line: (typeof lines)[number]) => boolean> = {
    alcohol: (l) => l.containsAlcohol === true || l.itemType === 'alcohol',
    shisha: (l) => l.itemType === 'shisha' || l.prepArea === 'shisha',
  }
  const when = order.dueAt ? new Date(Math.max(Date.parse(order.dueAt), ctx.now.getTime())) : ctx.now
  const stop = lines.length > 0 ? await ramadanStop(ctx, { channel: channel as Channel, at: when }) : null
  if (stop) throw conflict(stop, RAMADAN[stop])
  for (const kind of ['alcohol', 'shisha'] as const) {
    const names = lines.filter(of[kind]).map((l) => l.name)
    if (names.length === 0) continue
    const at = when
    // Ordered ahead with a booking, the only table-code order with a time on it: the venue's own yes to drinks
    // ahead was asked when the menu was offered, and staff see the ID at the table.
    const ahead = channel === 'table_qr' && order.dueAt !== null
    const { allowed, reason } = await mayServe(ctx, {
      kind,
      at,
      channel: ahead ? undefined : (channel as Channel),
    })
    if (!allowed && reason) throw conflict(`serve_${reason}`, WHY[reason], { kind, names })
    // Abu Dhabi: nobody under 21 sells, serves or handles it. Guests ordering by themselves have no staff file.
    if (kind === 'alcohol' && (await getBranch(ctx)).emirate === 'AUH' && (await underAlcoholAge(ctx))) {
      throw conflict('serve_underage_staff', 'Someone aged 21 or over has to serve alcohol', { kind, names })
    }
    if (kind === 'alcohol') await checkArea(ctx, await tableIdsOf(ctx, order.id), lines)
  }
}

/**
 * Where the licence covers only part of the venue, alcohol goes to tables of that part. Asked when it is ordered,
 * and when a bill that holds it moves. A bill with no table, such as a counter sale or a bar tab, is served at
 * the bar.
 */
export async function checkArea(
  ctx: Ctx,
  tableIds: readonly string[],
  lines: readonly { name: string; containsAlcohol?: boolean; itemType: string }[],
): Promise<void> {
  const names = lines.filter((l) => l.containsAlcohol === true || l.itemType === 'alcohol').map((l) => l.name)
  if (names.length === 0 || tableIds.length === 0 || !(await alcoholOnlyInLicensedArea(ctx))) return
  const outside = await tablesOutsideLicence(ctx, tableIds)
  if (outside.length > 0) {
    throw conflict('serve_outside_area', 'The licence does not cover this table', {
      kind: 'alcohol',
      names,
      tables: outside.join(', '),
    })
  }
}
