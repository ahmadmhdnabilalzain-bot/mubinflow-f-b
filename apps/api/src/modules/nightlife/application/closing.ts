import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { tradingDay } from './shared.ts'
import { lockTab, stillOpen, walkOut, writeOff } from './tabs.ts'

/*
 * A night does not end with tabs still open and nobody saying anything. Each is settled, carried over with a reason,
 * or written off with one, before a drawer is closed.
 */

/** Open tabs from an earlier night that nobody has carried over to this one. */
async function leftOpen(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('nightlife.tab')
    .select(['name', 'openedAt', 'keptDay'])
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .orderBy('openedAt')
    .execute()
  if (rows.length === 0) return []
  const today = await tradingDay(ctx)
  const { closingHour } = await getBranch(ctx, ctx.branch)
  return rows.filter(
    (r) =>
      businessDay(new Date(r.openedAt), closingHour) < today && (r.keptDay === null || r.keptDay < today),
  )
}

export async function assertNoTabsLeft(ctx: Ctx): Promise<void> {
  const tabs = await leftOpen(ctx)
  if (tabs.length === 0) return
  const names = tabs.map((x) => x.name).join(', ')
  throw conflict('tabs_open', `Tabs are still open from last night: ${names}`, { names, count: tabs.length })
}

/** The guest pays later today or tomorrow: the tab stays open, and the reason is kept. */
export async function keepTab(ctx: Ctx, id: string, reason: string): Promise<void> {
  const tab = await lockTab(ctx, id)
  stillOpen(tab)
  await ctx.tx
    .updateTable('nightlife.tab')
    .set({ keptDay: await tradingDay(ctx), keptReason: reason })
    .where('id', '=', id)
    .execute()
  await ctx.audit('nightlife.tab_kept', { entity: 'tab', entityId: id, details: { name: tab.name, reason } })
  await ctx.live('nightlife')
}

/** Given up on at once: invoiced as a walk-out, and what the card did not cover written off. */
export async function writeOffTab(ctx: Ctx, id: string, reason: string): Promise<void> {
  const { outstandingFils } = await walkOut(ctx, id, null)
  if (outstandingFils > 0) await writeOff(ctx, id)
  await ctx.audit('nightlife.tab_written_off', {
    entity: 'tab',
    entityId: id,
    details: { amountFils: outstandingFils, reason },
  })
}
