import type { TerminalTask, TillOpenTab } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { cancelOrder, orderView, removeLine } from '../../ordering/index.ts'
import { assertMinimumMet } from './minimum.ts'
import { tradingDay } from './shared.ts'
import { holdsOf, lockTab, releaseTabHold, stillOpen, walkOut, writeOff } from './tabs.ts'

/*
 * A night does not end with tabs still open and nobody saying anything. Each is settled, carried over with a reason,
 * or written off with one, before a drawer is closed.
 */

/** Every open tab, and whether it was left from an earlier night without anybody carrying it over to this one. */
async function openTabs(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('nightlife.tab')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .orderBy('openedAt')
    .execute()
  if (rows.length === 0) return []
  const today = await tradingDay(ctx)
  const { closingHour } = await getBranch(ctx, ctx.branch)
  return rows.map((tab) => {
    const carried = tab.keptDay !== null && tab.keptDay >= today
    return { tab, carried, lastNight: !carried && businessDay(new Date(tab.openedAt), closingHour) < today }
  })
}

export async function tillOpenTabs(ctx: Ctx): Promise<TillOpenTab[]> {
  const result: TillOpenTab[] = []
  for (const { tab, lastNight } of await openTabs(ctx)) {
    const held = tab.holdState === 'held'
    result.push({
      id: tab.id,
      name: tab.name,
      openFils: (await orderView(ctx, tab.orderId)).openFils,
      holdFils: held ? tab.holdFils : 0,
      codes: held ? holdsOf(tab).map((h) => h.ref) : [],
      lastNight,
      keptReason: tab.keptReason,
    })
  }
  return result
}

/**
 * A tab of last night holds up the drawer until it is settled, carried over or written off. One of tonight only has
 * to be seen: the night is not over.
 */
export async function assertNoTabsLeft(ctx: Ctx, close: { openTabsSeen: boolean }): Promise<void> {
  const tabs = await openTabs(ctx)
  const refuse = (code: 'tabs_open' | 'tabs_tonight', list: typeof tabs, what: string) => {
    const names = list.map((x) => x.tab.name).join(', ')
    return conflict(code, `${what}: ${names}`, { names, count: list.length })
  }
  const old = tabs.filter((x) => x.lastNight)
  if (old.length > 0) throw refuse('tabs_open', old, 'Tabs are still open from last night')
  const tonight = tabs.filter((x) => !x.carried)
  if (tonight.length > 0 && !close.openTabsSeen) {
    throw refuse('tabs_tonight', tonight, 'Tabs are still open tonight')
  }
}

/** A tab nothing was served on: closed, and its card given back. */
export async function closeTab(ctx: Ctx, id: string): Promise<{ byHand: TerminalTask[] }> {
  const tab = await lockTab(ctx, id)
  stillOpen(tab)
  const { lines } = await orderView(ctx, tab.orderId)
  for (const line of lines) if (line.state === 'draft') await removeLine(ctx, line.id)
  if (lines.some((l) => l.state === 'sent' || l.state === 'pending')) {
    throw conflict('tab_unpaid', 'Something was served on this tab: take the money for it')
  }
  // A table that agreed to a minimum spend does not get out of it by ordering nothing.
  await assertMinimumMet(ctx, tab.orderId)
  const byHand = await releaseTabHold(ctx, id)
  await ctx.tx.updateTable('nightlife.tab').set({ status: 'closed' }).where('id', '=', id).execute()
  await cancelOrder(ctx, tab.orderId, { reason: 'Nothing was served', made: false })
  await ctx.audit('nightlife.tab_closed_empty', { entity: 'tab', entityId: id, details: { name: tab.name } })
  await ctx.live('nightlife')
  return { byHand }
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
export async function writeOffTab(ctx: Ctx, id: string, reason: string): Promise<{ byHand: TerminalTask[] }> {
  const { outstandingFils, byHand } = await walkOut(ctx, id, null)
  if (outstandingFils > 0) await writeOff(ctx, id)
  await ctx.audit('nightlife.tab_written_off', {
    entity: 'tab',
    entityId: id,
    details: { amountFils: outstandingFils, reason },
  })
  return { byHand }
}
