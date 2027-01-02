import type { TodayThing, TodayThree } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { runsCompanyWork } from '../../../platform/responsibility.ts'
import { listBranches } from '../../identity/index.ts'
import { listHouseAccounts } from '../../ledger/index.ts'
import { topThings } from '../domain/three.ts'
import { branchesFor } from './access.ts'
import { alertRules } from './alerts.ts'
import { lostSales } from './lost.ts'
import { tradingDay } from './signals.ts'
import { suggestedActions } from './suggestions.ts'
import { tonightsProfit } from './tonight.ts'

/**
 * The owner's five minutes: of everything the system can see that somebody could act on, the three with the most money
 * behind them. Every figure is the one its own page shows.
 */

/** Kept for each person: a manager who waves a short drawer away must not hide it from the owner. */
const keyOf = (ctx: Ctx) => `insights.put_off_today.${ctx.actor.id ?? 'nobody'}`
const PutOff = z.object({ day: z.string(), keys: z.array(z.string()) })

type Thing = TodayThing
type Found = Omit<Thing, 'menuItemId' | 'priceFils'> & Partial<Pick<Thing, 'menuItemId' | 'priceFils'>>

interface Reach {
  branchIds: string[]
  day: string
  closingHour: number
  branchId: string | undefined
  /** Whether every branch is looked at, so that what belongs to the whole company counts. */
  whole: boolean
  may: (permission: Parameters<Ctx['can']>[0]) => boolean
}

const thing = (found: Found): Thing => ({ menuItemId: null, priceFils: null, ...found })

/** A price that no longer covers the ingredients well enough, or a dish that loses money. Worth a month. */
async function prices(ctx: Ctx, { may }: Reach): Promise<Thing[]> {
  if (!may('stock.view_cost')) return []
  const { actions } = await suggestedActions(ctx)
  return actions.map((a) =>
    thing({
      key: `${a.kind}:${a.menuItemId}`,
      kind: a.kind,
      worthFils: a.worthFils,
      params: {
        name: a.name,
        nameAr: a.nameAr ?? a.name,
        // Money in fils: the screen writes it in the reader's language.
        from: a.priceFils,
        to: a.newPriceFils ?? 0,
        cost: a.costFils,
      },
      link: '/reports/actions',
      menuItemId: a.menuItemId,
      priceFils: a.newPriceFils,
    }),
  )
}

/** Companies that are late paying. The money is the business's already. */
async function overdue(ctx: Ctx, { whole }: Reach): Promise<Thing[]> {
  if (!whole || !ctx.can('ledger.receivables') || !(await runsCompanyWork(ctx))) return []
  return (await listHouseAccounts(ctx))
    .filter((a) => a.overdueFils > 0)
    .map((a) =>
      thing({
        key: `collect:${a.id}`,
        kind: 'collect',
        worthFils: a.overdueFils,
        params: { name: a.name, nameAr: a.nameAr ?? a.name },
        link: '/money/customer-accounts',
      }),
    )
}

/** Somebody who could stop at the end of their normal day instead of running into extra time. */
async function sendHome(ctx: Ctx, reach: Reach): Promise<Thing[]> {
  if (!reach.may('ledger.view') || !(await runsCompanyWork(ctx))) return []
  const profit = await tonightsProfit(ctx, {
    branchIds: reach.branchIds,
    day: reach.day,
    closingHour: reach.closingHour,
    ledgerBranches: reach.whole ? [undefined] : reach.branchIds,
  })
  const hint = profit.hint
  if (!hint) return []
  return [
    thing({
      key: `send_home:${hint.job}:${hint.at}`,
      kind: 'send_home',
      worthFils: hint.savesFils,
      params: { job: hint.job, time: hint.at },
      link: '/team/attendance',
    }),
  ]
}

/** Dishes that are off sale now, with what they would usually have sold so far today. */
async function soldOut(ctx: Ctx, { branchIds, day, branchId }: Reach): Promise<Thing[]> {
  const off = await ctx.tx
    .selectFrom('insights.outage')
    .select('menuItemId')
    .distinct()
    .where('branchId', 'in', branchIds)
    .where('toAt', 'is', null)
    .execute()
  if (off.length === 0) return []
  const stillOff = new Set(off.map((r) => r.menuItemId))
  const lost = await lostSales(ctx, { from: day, to: day, branchId })
  return lost.dishes
    .filter((d) => stillOff.has(d.menuItemId) && d.fils)
    .map((d) =>
      thing({
        key: `sold_out:${d.menuItemId}`,
        kind: 'sold_out',
        worthFils: d.fils ?? 0,
        params: { name: d.name, nameAr: d.nameAr ?? d.name },
        link: '/pos/sold-out',
      }),
    )
}

/** Cash that was not in a drawer at yesterday's count, from the same amount upwards as the alert. */
async function cashShort(ctx: Ctx, { branchIds, day }: Reach): Promise<Thing[]> {
  const least = (await alertRules(ctx)).find((r) => r.kind === 'cash_short')?.threshold ?? 0
  const { rows } = await sql<{ value: string }>`
    select coalesce(sum(expected_fils - counted_fils), 0) as value from insights.drawer_count
    where business_day = ${addDays(day, -1)} and branch_id = any(${branchIds}::uuid[])
      and expected_fils > counted_fils and expected_fils - counted_fils >= ${least}`.execute(ctx.tx)
  const missing = Number(rows[0]?.value ?? 0)
  if (missing <= 0) return []
  return [
    thing({
      key: 'cash_short',
      kind: 'cash_short',
      worthFils: missing,
      params: {},
      link: '/money/shifts',
    }),
  ]
}

async function reachOf(ctx: Ctx, branchId: string | undefined): Promise<Reach> {
  const allowed = await branchesFor(ctx, 'insights.view', branchId)
  return {
    branchIds: allowed.map((b) => b.id),
    day: await tradingDay(ctx, allowed[0]?.id as string),
    closingHour: allowed[0]?.closingHour ?? 0,
    branchId,
    // A venue with one branch is the whole company, whether the branch is named or not.
    whole: allowed.length === (await listBranches(ctx)).length,
    may: (permission) => allowed.every((b) => ctx.inBranch(b.id).can(permission)),
  }
}

export async function todayThree(ctx: Ctx, branchId?: string): Promise<TodayThree> {
  const reach = await reachOf(ctx, branchId)
  const putOff = await ctx.setting(keyOf(ctx), PutOff, { day: '', keys: [] })
  const candidates: Thing[] = []
  // One after the other: they share the transaction.
  for (const find of [prices, overdue, sendHome, soldOut, cashShort]) {
    candidates.push(...(await find(ctx, reach)))
  }
  return topThings(candidates, new Set(putOff.day === reach.day ? putOff.keys : []))
}

/** "Not today": the thing returns tomorrow if it is still there. */
export async function putOffToday(ctx: Ctx, key: string): Promise<void> {
  const { day } = await reachOf(ctx, undefined)
  await ctx.lock(keyOf(ctx))
  const before = await ctx.setting(keyOf(ctx), PutOff, { day: '', keys: [] })
  const keys = before.day === day ? before.keys : []
  await ctx.saveSetting(keyOf(ctx), { day, keys: [...new Set([...keys, key])] }, null)
}
