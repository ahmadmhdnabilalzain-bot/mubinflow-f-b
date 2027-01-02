/**
 * Contests for the staff of a branch on what they really sold. Alcohol is never part of one: it cannot be chosen and
 * counts for nothing.
 */
import type { Contest, ContestInput, MyContest } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { itemIndex } from '../../catalog/index.ts'
import { listNames } from '../../identity/index.ts'
import { contestState, standings } from '../domain/contest.ts'
import { tradingDay } from './signals.ts'

const alcoholic = async (ctx: Ctx) => (await itemIndex(ctx)).filter((i) => i.containsAlcohol).map((i) => i.id)

export async function saveContest(ctx: Ctx, id: string, input: z.output<typeof ContestInput>): Promise<void> {
  if (input.endsOn < input.startsOn)
    throw invalid('contest_ends_before', 'A contest ends on or after the day it starts')
  const itemIds = input.metric === 'dishes' ? input.itemIds : []
  if (input.metric === 'dishes' && itemIds.length === 0)
    throw invalid('contest_needs_dishes', 'Choose the dishes that count')
  const banned = new Set(await alcoholic(ctx))
  if (itemIds.some((item) => banned.has(item))) {
    throw invalid('contest_alcohol', 'A contest cannot be about alcohol')
  }
  const values = {
    name: input.name,
    prize: input.prize,
    metric: input.metric,
    itemIds,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
  }
  await ctx.tx
    .insertInto('insights.contest')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, createdByName: ctx.actor.name, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values).where('insights.contest.branchId', '=', ctx.branch))
    .execute()
  await ctx.audit('insights.contest_saved', {
    entity: 'contest',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('insights', { branchId: ctx.branch })
}

export async function removeContest(ctx: Ctx, id: string): Promise<void> {
  const gone = await ctx.tx
    .deleteFrom('insights.contest')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .returning('name')
    .executeTakeFirst()
  if (!gone) throw notFound('Contest')
  await ctx.audit('insights.contest_removed', {
    entity: 'contest',
    entityId: id,
    details: { name: gone.name },
  })
}

interface Row {
  id: string
  name: string
  prize: string
  metric: string
  itemIds: string[]
  startsOn: string
  endsOn: string
}

/** What each person has sold towards one contest, from the invoices and credit notes of its days. */
async function scores(
  ctx: Ctx,
  row: Row,
  banned: string[],
  names: Map<string, { name: string; nameAr: string | null }>,
) {
  const dishes = row.metric === 'dishes'
  const { rows } = await sql<{ staff: string; score: string }>`
    select s.staff_id as staff, ${dishes ? sql`sum(l.qty)` : sql`sum(l.net_fils)`} as score
    from insights.sale_line l join insights.sale s on s.id = l.sale_id
    where s.company_id = ${ctx.companyId} and s.branch_id = ${ctx.branch} and s.staff_id is not null
      and s.business_day between ${row.startsOn} and ${row.endsOn}
      ${dishes ? sql`and l.menu_item_id = any(${row.itemIds}::uuid[])` : sql``}
      ${banned.length ? sql`and (l.menu_item_id is null or l.menu_item_id <> all(${banned}::uuid[]))` : sql``}
    group by s.staff_id`.execute(ctx.tx)
  return standings(
    rows.map((r) => {
      const person = names.get(r.staff)
      // Quantities are kept in thousandths of a portion.
      return {
        userId: r.staff,
        name: person?.name ?? '',
        nameAr: person?.nameAr ?? null,
        score: dishes ? Number(r.score) / 1000 : Number(r.score),
      }
    }),
  )
}

const rowsHere = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('insights.contest')
    .select(['id', 'name', 'prize', 'metric', 'itemIds', 'startsOn', 'endsOn'])
    .where('branchId', '=', ctx.branch)
    .orderBy('endsOn', 'desc')
    .orderBy('name')
    .limit(30)
    .execute()

async function read(ctx: Ctx): Promise<Contest[]> {
  const rows = await rowsHere(ctx)
  const [banned, people, today] = [
    await alcoholic(ctx),
    await listNames(ctx),
    await tradingDay(ctx, ctx.branch),
  ]
  const names = new Map(people.map((p) => [p.id, p]))
  const found: Contest[] = []
  for (const row of rows) {
    found.push({
      ...row,
      metric: row.metric as Contest['metric'],
      state: contestState(today, row.startsOn, row.endsOn),
      standings: await scores(ctx, row, banned, names),
    })
  }
  return found
}

export const contests = read

/**
 * What one member of staff sees: what is running or just over, the places, and their own figure. Money sold by
 * colleagues is theirs and the manager's, so for a sales contest only the places are shown.
 */
export async function myContests(ctx: Ctx): Promise<MyContest[]> {
  const me = ctx.actor.id
  const week = (date: string) =>
    new Date(Date.parse(`${date}T12:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10)
  const today = await tradingDay(ctx, ctx.branch)
  return (await read(ctx))
    .filter((c) => c.state !== 'coming' && c.endsOn >= week(today))
    .map(({ standings: all, itemIds: _, ...contest }) => {
      const own = all.find((s) => s.userId === me)
      return {
        ...contest,
        mine: own ? { place: own.place, score: own.score } : null,
        places: all.slice(0, 5).map((s) => ({
          place: s.place,
          name: s.name,
          nameAr: s.nameAr,
          score: contest.metric === 'dishes' || s.userId === me ? s.score : null,
        })),
      }
    })
}
