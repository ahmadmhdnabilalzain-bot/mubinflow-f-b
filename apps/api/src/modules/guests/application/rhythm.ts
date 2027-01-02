import type { SlipAction, SlippingGuest, TodayGuest } from '@mubinflow/contracts'
import { addDays, businessDay, daysBetween, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { listTables } from '../../floor/index.ts'
import { getBranch } from '../../identity/index.ts'
import { silenceOf, suggestFor } from '../domain/rhythm.ts'
import { readAllergies } from '../infrastructure/health.ts'
import { stableId } from '../infrastructure/stable.ts'
import { consentHistory, currentConsent } from './consent.ts'
import { childrenOf } from './family.ts'
import { catchUpHabits, pausesBetween, rhythmSettings } from './habits.ts'
import { phonesOf } from './profiles.ts'
import { owedTo } from './promises.ts'
import { liveGuests, usualOf } from './queries.ts'
import { askable } from './why-left.ts'

/** More than this in one day and the manager gets one summary instead of a pile of alerts. */
const ALERTS_ONE_BY_ONE = 5

/** Notices regulars who are clearly past their own rhythm, once per silence. */
export async function findMissingRegulars(ctx: Ctx): Promise<number> {
  await catchUpHabits(ctx)
  const today = localDate(ctx.now)
  const settings = await rhythmSettings(ctx)
  const candidates = await liveGuests(ctx)
    .select(['g.id', 'g.name', 'h.visitDays', 'h.usualBranchId'])
    .where('g.blockedReason', 'is', null)
    .where('h.visits', '>=', settings.minVisits)
    // Longer ago than a year and they are no longer a regular.
    .where('h.lastVisit', '>=', addDays(today, -365))
    .where('h.lastVisit', '<', addDays(today, -settings.minExtraDays))
    .execute()
  const pauses = pausesBetween(settings, addDays(today, -800), today)
  const found: {
    guestId: string
    name: string
    branchId: string | null
    usual: number
    days: number
    key: string
  }[] = []
  for (const guest of candidates) {
    const silence = silenceOf(guest.visitDays ?? [], today, settings, pauses)
    if (!silence) continue
    const added = await ctx.tx
      .insertInto('guests.slip')
      .values({
        id: stableId('guests.slip', ctx.companyId, guest.id, silence.lastVisit),
        companyId: ctx.companyId,
        guestId: guest.id,
        usualBranchId: guest.usualBranchId,
        lastVisit: silence.lastVisit,
        detectedOn: today,
        daysSince: silence.daysSince,
        usualDays: silence.usualDays,
      })
      .onConflict((c) => c.doNothing())
      .returning('id')
      .executeTakeFirst()
    if (!added) continue
    await ctx.emit('guests.slipping', {
      guestId: guest.id,
      daysSince: silence.daysSince,
      usualDays: silence.usualDays,
    })
    found.push({
      guestId: guest.id,
      name: guest.name,
      branchId: guest.usualBranchId,
      usual: silence.usualDays,
      days: silence.daysSince,
      key: `${guest.id}:${silence.lastVisit}`,
    })
  }
  if (found.length > ALERTS_ONE_BY_ONE) {
    for (const [branchId, list] of Map.groupBy(found, (f) => f.branchId)) {
      await ctx.notify({
        kind: 'guests.slipping_many',
        permission: 'guests.view',
        branchId,
        params: { count: list.length },
        link: '/guests/slipping',
        dedupeKey: `guests:slipping:${today}:${branchId}`,
      })
    }
  } else {
    for (const guest of found) {
      await ctx.notify({
        kind: 'guests.slipping',
        permission: 'guests.view',
        branchId: guest.branchId,
        params: { name: guest.name, usual: guest.usual, count: guest.days },
        link: '/guests/slipping',
        dedupeKey: `guests:slip:${guest.key}`,
      })
    }
  }
  if (found.length) await ctx.live('guests', { branchId: null })
  return found.length
}

/** What counts as spending a lot: the top tenth of guests by what they spend a month. */
export async function bigSpenderFrom(ctx: Ctx): Promise<number> {
  const row = await ctx.tx
    .selectFrom('guests.habit')
    .select(sql<number | null>`percentile_disc(0.9) within group (order by monthly_fils)`.as('fils'))
    .where('companyId', '=', ctx.companyId)
    .where('visits', '>', 0)
    .executeTakeFirst()
  return row?.fils ? Number(row.fils) : Number.MAX_SAFE_INTEGER
}

export async function listSlipping(
  ctx: Ctx,
  show: 'open' | 'returned',
): Promise<{ items: SlippingGuest[]; contacted: number; returned: number }> {
  const today = localDate(ctx.now)
  const since = addDays(today, -90)
  let query = liveGuests(ctx)
    .innerJoin('guests.slip as s', 's.guestId', 'g.id')
    .select([
      's.id',
      'g.id as guestId',
      'g.name',
      'g.regularNumber',
      'g.vip',
      's.lastVisit',
      's.usualDays',
      's.action',
      's.actionNote',
      's.actionAt',
      's.actionBy',
      's.returnedOn',
      's.askedAt',
      's.why',
      's.whyComment',
      'h.monthlyFils',
      'h.favourites',
    ])
  query =
    show === 'open'
      ? query
          .where('s.returnedOn', 'is', null)
          .where((eb) => eb.or([eb('s.action', 'is', null), eb('s.action', '<>', 'dismissed')]))
      : query.where('s.returnedOn', '>=', since)
  const rows = await query
    // Not yet dealt with first, then the ones worth most.
    .orderBy(sql`s.action is not null`)
    .orderBy('h.monthlyFils', (o) => o.desc().nullsLast())
    .limit(200)
    .execute()
  const ids = rows.map((r) => r.guestId)
  const phones = await phonesOf(ctx, ids)
  const threshold = await bigSpenderFrom(ctx)
  const unhappy = new Set(
    ids.length
      ? (
          await ctx.tx
            .selectFrom('guests.feedback')
            .select('guestId')
            .where('guestId', 'in', ids)
            .where('rating', '<=', 2)
            .where('at', '>=', `${since}T00:00:00Z`)
            .execute()
        ).map((r) => r.guestId)
      : [],
  )
  const may = await askable(ctx, ids)
  const items: SlippingGuest[] = []
  for (const row of rows) {
    const consent = currentConsent(await consentHistory(ctx, row.guestId))
    items.push({
      id: row.id,
      guestId: row.guestId,
      name: row.name,
      regularNumber: String(row.regularNumber),
      phone: phones.get(row.guestId)?.[0] ?? null,
      vip: row.vip,
      lastVisit: row.lastVisit,
      daysSince: daysBetween(row.lastVisit, row.returnedOn ?? today),
      usualDays: row.usualDays,
      monthlyFils: row.monthlyFils ?? 0,
      usual: usualOf(row.favourites),
      suggestion: suggestFor({
        unhappy: unhappy.has(row.guestId),
        vip: row.vip,
        bigSpender: (row.monthlyFils ?? 0) >= threshold,
        mayCall: consent.marketing.includes('call'),
        mayMessage: consent.marketing.some((c) => c !== 'call'),
      }),
      action: row.action as SlippingGuest['action'],
      actionNote: row.actionNote,
      actionAt: row.actionAt,
      actionBy: row.actionBy,
      returnedOn: row.returnedOn,
      canAsk: may.has(row.guestId) && row.why === null && row.returnedOn === null,
      askedAt: row.askedAt,
      why: row.why as SlippingGuest['why'],
      whyComment: row.whyComment,
    })
  }
  // Of the missing regulars of the last three months: how many were contacted, and how many came back.
  const counts = await ctx.tx
    .selectFrom('guests.slip')
    .select([
      sql<number>`count(*) filter (where action is not null and action <> 'dismissed')::int`.as('contacted'),
      sql<number>`count(*) filter (where returned_on is not null)::int`.as('returned'),
    ])
    .where('companyId', '=', ctx.companyId)
    .where('detectedOn', '>=', since)
    .executeTakeFirstOrThrow()
  return { items, ...counts }
}

export async function recordSlipAction(
  ctx: Ctx,
  id: string,
  input: { action: z.infer<typeof SlipAction>; note?: string | null | undefined },
): Promise<void> {
  const row = await ctx.tx
    .updateTable('guests.slip')
    .set({
      action: input.action,
      actionNote: input.note || null,
      actionAt: ctx.now.toISOString(),
      actionBy: ctx.actor.name,
    })
    .where('id', '=', id)
    .returning('guestId')
    .executeTakeFirst()
  if (!row) throw notFound('Record')
  await ctx.audit('guests.slip_followed_up', {
    entity: 'guest',
    entityId: row.guestId,
    details: { action: input.action },
  })
  await ctx.live('guests', { id: row.guestId, branchId: null })
}

/** Regulars in the house now, those with a booking today, and those who usually come on a day like this. */
export async function regularsToday(ctx: Ctx): Promise<TodayGuest[]> {
  const branch = await getBranch(ctx)
  const today = businessDay(ctx.now, branch.closingHour)
  const hour = (h: number) => `${String(h).padStart(2, '0')}:00:00+04:00`
  const dayStart = new Date(`${today}T${hour(branch.closingHour)}`).toISOString()
  const dayEnd = new Date(`${addDays(today, 1)}T${hour(branch.closingHour)}`).toISOString()

  const here = await ctx.tx
    .selectFrom('guests.presence')
    .select(['guestId', 'tableIds', 'since'])
    .where('companyId', '=', ctx.companyId)
    .where('branchId', '=', branch.id)
    .where('leftAt', 'is', null)
    .where('guestId', 'is not', null)
    // An order nobody closed does not keep a guest in the house for days.
    .where('since', '>', new Date(ctx.now.getTime() - 18 * 3_600_000).toISOString())
    .orderBy('since', 'desc')
    .execute()
  const booked = await ctx.tx
    .selectFrom('guests.expected')
    .select(['guestId', 'at'])
    .where('companyId', '=', ctx.companyId)
    .where('branchId', '=', branch.id)
    .where('status', '=', 'booked')
    .where('guestId', 'is not', null)
    .where('at', '>=', dayStart)
    .where('at', '<', dayEnd)
    .orderBy('at')
    .execute()
  const usual = await liveGuests(ctx)
    .select('g.id')
    .where('h.usualBranchId', '=', branch.id)
    .where('h.regular', '=', true)
    .where('h.usualWeekday', '=', new Date(`${today}T00:00:00Z`).getUTCDay())
    .where('h.lastVisit', '<', today)
    // Due by their rhythm, and not already missing.
    .where(sql<boolean>`h.last_visit + h.usual_gap_days <= ${today}::date + 1`)
    .where(
      sql<boolean>`not exists (select 1 from guests.slip s where s.guest_id = g.id and s.returned_on is null)`,
    )
    .orderBy('h.usualHour')
    .limit(30)
    .execute()

  const why = new Map<string, Pick<TodayGuest, 'why' | 'tables' | 'at'>>()
  const tables = here.length ? new Map((await listTables(ctx)).map((t) => [t.id, t.name])) : new Map()
  for (const row of here) {
    if (!row.guestId || why.has(row.guestId)) continue
    const names = row.tableIds.flatMap((id) => tables.get(id) ?? [])
    why.set(row.guestId, { why: 'here', tables: names, at: row.since })
  }
  for (const row of booked) {
    if (row.guestId && !why.has(row.guestId)) why.set(row.guestId, { why: 'booked', tables: [], at: row.at })
  }
  for (const row of usual) {
    if (!why.has(row.id)) why.set(row.id, { why: 'usual', tables: [], at: null })
  }
  if (why.size === 0) return []
  const ids = [...why.keys()]
  const guests = await liveGuests(ctx)
    .select([
      'g.id',
      'g.name',
      'g.regularNumber',
      'g.vip',
      'g.blockedReason',
      'g.avoids',
      'g.note',
      'h.visits',
      'h.usualHour',
      'h.favourites',
    ])
    .where('g.id', 'in', ids)
    .execute()
  const allergies = ctx.can('guests.health') ? await readAllergies(ctx, ids) : new Map()
  const byId = new Map(guests.map((g) => [g.id, g]))
  const promises = await owedTo(ctx, ids)
  const children = await childrenOf(ctx, ids, ctx.can('guests.health'))
  return ids.flatMap((id) => {
    const g = byId.get(id)
    const reason = why.get(id)
    if (!g || !reason) return []
    return [
      {
        guestId: id,
        name: g.name,
        regularNumber: String(g.regularNumber),
        vip: g.vip,
        blocked: g.blockedReason !== null,
        visits: g.visits ?? 0,
        ...reason,
        usualHour: g.usualHour,
        avoids: g.avoids,
        allergies: allergies.get(id) ?? [],
        usual: usualOf(g.favourites),
        note: g.note,
        promises: promises.get(id) ?? [],
        children: children.get(id) ?? [],
      },
    ]
  })
}
