import type { OwnerHome } from '@mubinflow/contracts'
import { addDays, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { commissionDue } from '../../channels/index.ts'
import { dayTakings, profitNowFigures } from '../../ledger/index.ts'
import { branchWagesTonight } from '../../people/index.ts'
import { clockText, expectedMinute, LEAST_DAYS } from '../domain/clock.ts'
import { shareOfDay, usualLastHour } from '../domain/so-far.ts'
import { readFees } from './fees.ts'
import { salesBetween } from './totals.ts'

interface Tonight {
  branchIds: string[]
  day: string
  closingHour: number
  /** The branches the books are read for. One undefined: the whole company, with what belongs to no branch. */
  ledgerBranches: (string | undefined)[]
}

const HOUR = 3_600_000
const clockTime = (at: Date) =>
  new Date(at.getTime() + UAE_OFFSET_MINUTES * 60_000).toISOString().slice(11, 16)

/**
 * Profit while it is still tonight: sales and ingredients as they are, wages of those clocked in, and the day's share of
 * rent and the rest only up to this time of day.
 */
export async function tonightsProfit(ctx: Ctx, input: Tonight): Promise<NonNullable<OwnerHome['profit']>> {
  const { branchIds, day, closingHour } = input
  const books = { salesFils: 0, foodFils: 0, staffFils: 0, otherFils: 0, cashFils: 0 }
  const taken = { cardFils: 0, appFils: 0, bookedFeesFils: 0, bookedCommissionFils: 0 }
  let payrollEstimated = false
  for (const branchId of input.ledgerBranches) {
    const range = { from: day, to: day, ...(branchId ? { branchId } : {}) }
    const figures = await profitNowFigures(ctx, range)
    books.salesFils += figures.salesFils
    books.foodFils += figures.foodFils
    books.staffFils += figures.staffFils ?? 0
    books.otherFils += figures.otherFils ?? 0
    books.cashFils += figures.cashFils ?? 0
    payrollEstimated ||= figures.staffEstimated
    const takings = await dayTakings(ctx, range)
    taken.cardFils += takings.cardFils
    taken.appFils += takings.appFils
    taken.bookedFeesFils += takings.bookedFeesFils
    taken.bookedCommissionFils += takings.bookedCommissionFils
  }

  const hoursSold = await usualHours(ctx, branchIds, day)
  const local = new Date(ctx.now.getTime() + UAE_OFFSET_MINUTES * 60_000)
  const share = shareOfDay(
    hoursSold,
    { hour: local.getUTCHours(), minute: local.getUTCMinutes() },
    closingHour,
  )
  const lastHour = usualLastHour(hoursSold, closingHour)
  const midnight = Date.parse(`${day}T00:00:00Z`) - UAE_OFFSET_MINUTES * 60_000
  const close = lastHour === null ? null : new Date(midnight + lastHour * HOUR)

  const clocked = { soFar: 0, whole: 0, any: false }
  let hint: NonNullable<OwnerHome['profit']>['hint'] = null
  for (const id of branchIds) {
    const wages = await branchWagesTonight(ctx.inBranch(id), day, close)
    if (!wages) continue
    clocked.any = true
    clocked.soFar += wages.soFarFils
    clocked.whole += wages.dayFils
    const idea = wages.sendHome
    if (idea && idea.savesFils > (hint?.savesFils ?? 0)) {
      hint = { job: idea.job, at: clockTime(idea.at), savesFils: idea.savesFils }
    }
  }
  const wagesFils = clocked.any ? clocked.soFar : Math.round(books.staffFils * share)

  const fees = await sellingFees(ctx, { day, branchIds }, taken)
  // Fees are counted as they stand; the rest of the running costs only as far as the day has gone.
  const fixedFils = Math.round((books.otherFils - taken.bookedFeesFils) * share)
  const feesFils = fees.fils
  const netFils = books.salesFils - books.foodFils - wagesFils - fixedFils - feesFils - books.cashFils

  // A whole day of wages and running costs is what sales have to cover.
  const dayCosts = (clocked.any ? clocked.whole : books.staffFils) + books.otherFils - taken.bookedFeesFils
  // Of each dirham sold, what is left for those costs. Before the first sale it is what the last four weeks left.
  const margin =
    books.salesFils > 0
      ? { salesFils: books.salesFils, leftFils: books.salesFils - books.foodFils - feesFils }
      : await usualMargin(ctx, input)
  let breakEven: NonNullable<OwnerHome['profit']>['breakEven'] = null
  if (margin.salesFils > 0 && margin.leftFils > 0 && dayCosts > 0) {
    const needed = Math.ceil((dayCosts * margin.salesFils) / margin.leftFils)
    const reachedAtTime = await reachedAt(ctx, branchIds, day, needed)
    const usual = await usualDay(ctx, branchIds, day)
    const sold = (await salesBetween(ctx, { from: day, to: day, branchIds })).netFils
    const expected =
      reachedAtTime === null && usual.days >= LEAST_DAYS
        ? expectedMinute(
            usual.hours,
            closingHour,
            { hour: local.getUTCHours(), minute: local.getUTCMinutes() },
            needed - sold,
          )
        : null
    breakEven = {
      salesFils: needed,
      reachedAt: reachedAtTime,
      expectedAt: expected === null ? null : clockText(expected),
      usualDays: usual.days,
    }
  }

  return {
    netFils,
    staffEstimated: clocked.any || payrollEstimated,
    dayShareBp: Math.round(share * 10_000),
    salesFils: books.salesFils,
    foodFils: books.foodFils,
    foodEstimated: await uncosted(ctx, branchIds, day),
    wagesFils,
    wagesFrom: clocked.any ? 'clock' : 'books',
    fixedFils,
    feesFils,
    feesEstimated: fees.estimated,
    cashFils: books.cashFils,
    breakEven,
    hint,
  }
}

/**
 * Card and delivery-app fees of the day. The owner's card rate, else what the books hold. Commission is what the books
 * hold plus the agreed rate on what no statement covers yet; without agreed rates, the owner's own figure.
 */
async function sellingFees(
  ctx: Ctx,
  of: { day: string; branchIds: string[] },
  taken: { cardFils: number; appFils: number; bookedFeesFils: number; bookedCommissionFils: number },
) {
  const rates = await readFees(ctx)
  const card =
    rates.cardBp > 0
      ? Math.round((taken.cardFils * rates.cardBp) / 10_000)
      : taken.bookedFeesFils - taken.bookedCommissionFils
  const due = await commissionDue(ctx, of.day, of.branchIds)
  let app = taken.bookedCommissionFils + due
  const guessed = app === 0 ? Math.round((taken.appFils * rates.aggregatorBp) / 10_000) : 0
  app += guessed
  return { fils: card + app, estimated: rates.cardBp > 0 || due > 0 || guessed > 0 }
}

/** What was left of the sales after ingredients and fees over the four weeks before the day, from the books. */
async function usualMargin(ctx: Ctx, input: Tonight): Promise<{ salesFils: number; leftFils: number }> {
  let salesFils = 0
  let leftFils = 0
  for (const branchId of input.ledgerBranches) {
    const range = {
      from: addDays(input.day, -28),
      to: addDays(input.day, -1),
      ...(branchId ? { branchId } : {}),
    }
    const figures = await profitNowFigures(ctx, range)
    salesFils += figures.salesFils
    leftFils += figures.salesFils - figures.foodFils - (await dayTakings(ctx, range)).bookedFeesFils
  }
  return { salesFils, leftFils }
}

/** What each hour brings on this day of the week, over the last eight of them that traded. */
async function usualDay(ctx: Ctx, branchIds: string[], day: string) {
  const days = Array.from({ length: 8 }, (_, i) => addDays(day, -7 * (i + 1)))
  const { rows } = await sql<{ hour: number; net: string; days: string }>`
    with traded as (
      select s.business_day, s.hour, s.net_fils from insights.sale s
      where s.business_day = any(${days}::date[]) and s.branch_id = any(${branchIds}::uuid[]) and s.order_id is not null
    )
    select hour, sum(net_fils) as net, (select count(distinct business_day) from traded) as days
    from traded group by hour`.execute(ctx.tx)
  const count = Number(rows[0]?.days ?? 0)
  return { days: count, hours: rows.map((r) => ({ hour: r.hour, usualFils: Number(r.net) / count })) }
}

/** The hours of the day that usually sell, over the last four weeks. */
async function usualHours(ctx: Ctx, branchIds: string[], day: string): Promise<number[]> {
  const { rows } = await sql<{ hour: number }>`
    select distinct s.hour from insights.sale s where s.business_day >= ${addDays(day, -28)}
      and s.business_day < ${day} and s.branch_id = any(${branchIds}::uuid[]) and s.order_id is not null`.execute(
    ctx.tx,
  )
  return rows.map((r) => r.hour)
}

async function uncosted(ctx: Ctx, branchIds: string[], day: string): Promise<boolean> {
  const { rows } = await sql<{ some: boolean }>`
    select exists (select 1 from insights.sale_line l where l.business_day = ${day}
      and l.branch_id = any(${branchIds}::uuid[]) and l.net_fils > 0 and (not l.costed or l.incomplete)) as "some"`.execute(
    ctx.tx,
  )
  return rows[0]?.some ?? false
}

/** The time of the sale that covered the day's costs, if one has. */
async function reachedAt(ctx: Ctx, branchIds: string[], day: string, needed: number): Promise<string | null> {
  const { rows } = await sql<{ at: string }>`
    select issued_at as at from (
      select s.issued_at, sum(s.net_fils) over (order by s.issued_at) as sold from insights.sale s
       where s.business_day = ${day} and s.branch_id = any(${branchIds}::uuid[])
    ) so_far where sold >= ${needed} order by issued_at limit 1`.execute(ctx.tx)
  return rows[0] ? clockTime(new Date(rows[0].at)) : null
}
