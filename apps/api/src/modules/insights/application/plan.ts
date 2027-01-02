import type { VenuePlan, VenuePlanQuery } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { profitNowFigures } from '../../ledger/index.ts'
import { leftOf, newBranch, otherHours, otherWages, type Weeks } from '../domain/plan.ts'
import { branchesFor } from './access.ts'
import { tradingDay } from './signals.ts'
import { within } from './totals.ts'

const DAYS = 28

interface Hour {
  /** Hours counted from midnight of the business day, so that 1 in the morning is 25. */
  place: number
  netFils: number
  days: number
}

async function hoursSold(ctx: Ctx, branch: { id: string; closingHour: number }, from: string, to: string) {
  const scope = { from, to, branchIds: [branch.id] }
  const { rows } = await sql<{ hour: number; net: string; days: string }>`
    select s.hour, sum(s.net_fils) as net, count(distinct s.business_day) as days from insights.sale s
    where ${within(scope, 's')} and s.doc = 'invoice' and s.replaces_invoice_id is null
    group by 1`.execute(ctx.tx)
  const traded = await sql<{ days: string }>`
    select count(distinct s.business_day) as days from insights.sale s
    where ${within(scope, 's')} and s.doc = 'invoice'`.execute(ctx.tx)
  const hours: Hour[] = rows
    .map((r) => ({
      place: r.hour < branch.closingHour ? r.hour + 24 : r.hour,
      netFils: Number(r.net),
      days: Number(r.days),
    }))
    .sort((a, b) => a.place - b.place)
  const tradingDays = Number(traded.rows[0]?.days ?? 0)
  // An hour that sold on a few days only, a late private party say, is not an opening hour.
  const usual = hours.filter((h) => h.days * 4 >= tradingDays)
  return { hours, tradingDays, first: usual[0]?.place, last: usual.at(-1)?.place }
}

async function weeksOf(ctx: Ctx, branchId: string, from: string, to: string): Promise<Weeks> {
  const f = await profitNowFigures(ctx, { from, to, branchId })
  return {
    salesFils: f.salesFils,
    foodFils: f.foodFils,
    staffFils: f.staffFils ?? 0,
    otherFils: (f.otherFils ?? 0) + (f.cashFils ?? 0),
  }
}

const total = (hours: Hour[], keep: (place: number) => boolean) =>
  hours.filter((h) => keep(h.place)).reduce((s, h) => s + h.netFils, 0)

export async function plan(ctx: Ctx, query: VenuePlanQuery): Promise<VenuePlan> {
  const allowed = await branchesFor(ctx, 'ledger.view', query.branchId)
  const branch = allowed[0] as (typeof allowed)[number]
  const to = addDays(await tradingDay(ctx, branch.id), -1)
  const from = addDays(to, 1 - DAYS)
  const weeks = await weeksOf(ctx, branch.id, from, to)
  const sold = await hoursSold(ctx, branch, from, to)
  const { first, last, tradingDays } = sold

  let hours: VenuePlan['hours'] = null
  if (query.opensAt !== undefined && first !== undefined && last !== undefined) {
    const wanted = query.opensAt < branch.closingHour ? query.opensAt + 24 : query.opensAt
    const added = first - wanted
    // Nothing to try when it opens after its last selling hour.
    if (added !== 0 && wanted <= last) {
      let source: 'actual' | 'branch' | 'unknown' = 'actual'
      let sales: number | null = total(sold.hours, (p) => p < wanted)
      if (added > 0) {
        // Only a branch already open then says what an earlier hour sells: a lunch hour says nothing about seven.
        source = 'unknown'
        sales = null
        for (const other of await branchesFor(ctx, 'ledger.view')) {
          if (other.id === branch.id) continue
          const theirs = await hoursSold(ctx, other, from, to)
          if (theirs.first === undefined || theirs.first > wanted) continue
          // What those hours are beside the rest of that branch's day, applied to this one.
          const early = total(theirs.hours, (p) => p >= wanted && p < first)
          const rest = total(theirs.hours, (p) => p >= first)
          if (rest === 0) continue
          source = 'branch'
          sales = Math.round((total(sold.hours, (p) => p >= first) * early) / rest)
          break
        }
      }
      hours = {
        opensAt: query.opensAt,
        from: source,
        ...otherHours({
          weeks,
          tradingDays,
          hoursSelling: last - first + 1,
          added,
          hoursSalesFils: sales,
        }),
      }
    }
  }

  const made =
    query.sizeBp === undefined
      ? null
      : newBranch({
          like: weeks,
          sizeBp: query.sizeBp,
          ...(query.otherFils === undefined ? {} : { otherFils: query.otherFils }),
          setUpFils: query.setUpFils ?? 0,
        })
  return {
    branchId: branch.id,
    from,
    to,
    tradingDays,
    weeks: { ...weeks, leftFils: leftOf(weeks) },
    opensAt: first === undefined ? null : first % 24,
    closesAt: last === undefined ? null : (last + 1) % 24,
    hours,
    wages: query.wageBp ? otherWages(weeks, query.wageBp) : null,
    newBranch: made,
  }
}
