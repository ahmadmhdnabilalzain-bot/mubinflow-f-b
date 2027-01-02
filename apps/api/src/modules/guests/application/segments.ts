import { type Audience, READY_SEGMENTS, type ReadySegment, type SegmentRule } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { type SqlBool, sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { notFound } from '../../../platform/errors.ts'
import { type GuestQuery, liveGuests } from './queries.ts'
import { bigSpenderFrom } from './rhythm.ts'

type Channel = 'sms' | 'whatsapp' | 'email' | 'app'

/** Conditions of a segment. Allergies are health data and can never be one. */
function byRules(query: GuestQuery, rules: readonly SegmentRule[], today: string): GuestQuery {
  return rules.reduce((q, { field, op, value }) => {
    const compare = op === 'at_least' ? '>=' : op === 'at_most' ? '<=' : '='
    const number = Number(value) || 0
    switch (field) {
      case 'visits':
        return q.where(sql<number>`coalesce(h.visits, 0)`, compare, number)
      case 'days_since_visit':
        return q
          .where('h.lastVisit', 'is not', null)
          .where(sql<number>`${today}::date - h.last_visit`, compare, number)
      case 'monthly_fils':
        return q.where(sql<number>`coalesce(h.monthly_fils, 0)`, compare, number)
      case 'total_fils':
        return q.where(sql<number>`coalesce(h.total_fils, 0)`, compare, number)
      case 'lunch_percent':
        return q
          .where('h.visits', '>', 0)
          .where(sql<number>`h.lunch_visits * 100 / h.visits`, compare, number)
      case 'birthday_month':
        return q.where('g.birthMonth', '=', number)
      case 'vip':
        return q.where('g.vip', '=', value === true || value === 'true')
      case 'tag':
        return q.where(
          sql<SqlBool>`exists (select 1 from unnest(g.tags) t where lower(t) = lower(${String(value)}))`,
        )
      case 'language':
        return q.where('g.language', '=', value === 'ar' ? 'ar' : 'en')
      case 'favourite_item':
        return q.where(sql<SqlBool>`h.favourite_item_ids @> array[${String(value)}]::uuid[]`)
      case 'branch':
        return q.where(sql<SqlBool>`h.usual_branch_id = ${String(value)}::uuid`)
      default:
        return q
    }
  }, query)
}

/** The ready-made groups, which need no setting up. */
function byReady(query: GuestQuery, key: ReadySegment, today: string, bigSpender: number): GuestQuery {
  switch (key) {
    case 'all':
      return query
    case 'regular':
      return query.where('h.regular', '=', true)
    case 'new':
      return query.where('h.firstVisit', '>=', addDays(today, -30))
    case 'slipping':
      return query.where(sql<SqlBool>`exists (select 1 from guests.slip s where s.guest_id = g.id
        and s.returned_on is null and s.action is distinct from 'dismissed')`)
    case 'big_spenders':
      return query.where('h.monthlyFils', '>=', bigSpender)
    case 'birthdays':
      return query.where('g.birthMonth', '=', Number(today.slice(5, 7)))
    case 'lunch':
      return byRules(
        query,
        [
          { field: 'visits', op: 'at_least', value: 2 },
          { field: 'lunch_percent', op: 'at_least', value: 60 },
        ],
        today,
      )
    case 'vip':
      return query.where('g.vip', '=', true)
    case 'blocked':
      return query.where('g.blockedReason', 'is not', null)
  }
}

/** Narrows a list of guests to an audience. */
export async function narrowTo(ctx: Ctx, audience: Audience): Promise<(q: GuestQuery) => GuestQuery> {
  const today = localDate(ctx.now)
  if ('ready' in audience) {
    const bigSpender = audience.ready === 'big_spenders' ? await bigSpenderFrom(ctx) : 0
    return (q) => byReady(q, audience.ready, today, bigSpender)
  }
  if ('rules' in audience) return (q) => byRules(q, audience.rules, today)
  const saved = await ctx.tx
    .selectFrom('guests.segment')
    .select('rules')
    .where('id', '=', audience.segmentId)
    .executeTakeFirst()
  if (!saved) throw notFound('Segment')
  const rules = saved.rules as unknown as SegmentRule[]
  return (q) => byRules(q, rules, today)
}

/** Those of an audience who agreed to this channel, have an address for it and are not blocked. */
export function reachable(query: GuestQuery, channel: Channel): GuestQuery {
  return query
    .where('g.blockedReason', 'is', null)
    .where(sql<SqlBool>`(select c.granted from guests.consent c where c.guest_id = g.id and c.purpose = 'marketing'
      and c.channel = ${channel} order by c.at desc, c.row_version desc limit 1)`)
    .where(
      channel === 'app'
        ? sql<SqlBool>`exists (select 1 from guests.app_subscription a where a.guest_id = g.id)`
        : channel === 'email'
          ? sql<SqlBool>`g.email is not null`
          : sql<SqlBool>`exists (select 1 from guests.phone p where p.guest_id = g.id)`,
    )
}

const size = async (query: GuestQuery) =>
  (await query.select(sql<number>`count(*)::int`.as('n')).executeTakeFirstOrThrow()).n

export async function countAudience(ctx: Ctx, input: { audience: Audience; channel?: Channel | undefined }) {
  const narrow = await narrowTo(ctx, input.audience)
  return {
    count: await size(narrow(liveGuests(ctx))),
    reachable: input.channel ? await size(reachable(narrow(liveGuests(ctx)), input.channel)) : 0,
  }
}

export async function listSegments(ctx: Ctx) {
  const ready = []
  for (const key of READY_SEGMENTS) {
    const narrow = await narrowTo(ctx, { ready: key })
    ready.push({ key, count: await size(narrow(liveGuests(ctx))) })
  }
  const saved = await ctx.tx
    .selectFrom('guests.segment')
    .select(['id', 'name', 'rules'])
    .orderBy('name')
    .execute()
  const own = []
  for (const segment of saved) {
    const rules = segment.rules as unknown as SegmentRule[]
    own.push({
      id: segment.id,
      name: segment.name,
      rules,
      count: await size(byRules(liveGuests(ctx), rules, localDate(ctx.now))),
    })
  }
  return { ready, own }
}

export async function saveSegment(ctx: Ctx, id: string, input: { name: string; rules: SegmentRule[] }) {
  const values = { name: input.name, rules: json(input.rules) }
  await ctx.tx
    .insertInto('guests.segment')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.audit('guests.segment_saved', { entity: 'segment', entityId: id, details: { name: input.name } })
  await ctx.live('guests', { branchId: null })
}
