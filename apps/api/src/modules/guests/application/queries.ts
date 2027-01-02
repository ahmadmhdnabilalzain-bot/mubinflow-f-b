import type { Favourite, GuestCard, GuestProfile, GuestSummary, Habits } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { type SqlBool, sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { planSearch } from '../domain/names.ts'
import { readAllergies } from '../infrastructure/health.ts'
import { consentHistory, currentConsent } from './consent.ts'
import { childrenOf } from './family.ts'
import { loyaltyFor } from './loyalty.ts'
import { phonesOf, requireGuest } from './profiles.ts'
import { owedTo } from './promises.ts'

/** Profiles that are people: not erased, not merged away. */
export function liveGuests(ctx: Ctx) {
  return ctx.tx
    .selectFrom('guests.guest as g')
    .leftJoin('guests.habit as h', 'h.guestId', 'g.id')
    .where('g.companyId', '=', ctx.companyId)
    .where('g.erasedAt', 'is', null)
    .where('g.mergedInto', 'is', null)
}
export type GuestQuery = ReturnType<typeof liveGuests>

/** Every word typed must be found, as written or by its consonants in the other script. */
export function matching(query: GuestQuery, typed: string): GuestQuery {
  const plan = planSearch(typed)
  if (plan.kind === 'empty') return query
  if (plan.kind === 'number') {
    return query.where((eb) =>
      eb.or([
        ...(plan.regular !== null && plan.regular < 2 ** 31
          ? [eb('g.regularNumber', '=', plan.regular)]
          : []),
        ...(plan.phone ? [eb('g.search', 'like', `%${plan.phone}%`)] : []),
        // Too short to mean anything else.
        sql<SqlBool>`false`,
      ]),
    )
  }
  return plan.words.reduce(
    (q, word) =>
      q.where((eb) =>
        eb.or([
          eb('g.search', 'like', `%${word.text}%`),
          ...(word.skeleton ? [eb('g.search', 'like', `% ^${word.skeleton}%`)] : []),
        ]),
      ),
    query,
  )
}

export const summaryColumns = (query: GuestQuery) =>
  query.select([
    'g.id',
    'g.name',
    'g.regularNumber',
    'g.language',
    'g.vip',
    'g.blockedReason',
    'g.tags',
    'h.visits',
    'h.lastVisit',
    'h.monthlyFils',
    sql<boolean>`exists (select 1 from guests.slip s where s.guest_id = g.id and s.returned_on is null
      and s.action is distinct from 'dismissed')`.as('slipping'),
  ])

export async function toSummaries(
  ctx: Ctx,
  rows: Awaited<ReturnType<ReturnType<typeof summaryColumns>['execute']>>,
): Promise<GuestSummary[]> {
  const phones = await phonesOf(
    ctx,
    rows.map((r) => r.id),
  )
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    regularNumber: String(row.regularNumber),
    phone: phones.get(row.id)?.[0] ?? null,
    language: row.language as 'en' | 'ar',
    vip: row.vip,
    blocked: row.blockedReason !== null,
    tags: row.tags,
    visits: row.visits ?? 0,
    lastVisit: row.lastVisit,
    monthlyFils: row.monthlyFils ?? 0,
    slipping: row.slipping,
  }))
}

type Named = { name: string; nameAr: string | null }
export const usualOf = (favourites: unknown): Named[] => {
  const f = favourites as { food?: Favourite[]; drinks?: Favourite[] } | null
  return [f?.drinks?.[0], f?.food?.[0]].flatMap((x) => (x ? [{ name: x.name, nameAr: x.nameAr }] : []))
}

/**
 * For the people serving: find the guest in front of them. Needs enough to identify someone, so the list
 * cannot be read through it.
 */
export async function lookupGuests(ctx: Ctx, typed: string): Promise<GuestCard[]> {
  const plan = planSearch(typed)
  const enough =
    plan.kind === 'number'
      ? plan.phone !== null || (plan.regular ?? 0) >= 1000
      : plan.kind === 'words' && plan.words.some((w) => w.text.length >= 3)
  if (!enough) return []
  const regular = plan.kind === 'number' ? (plan.regular ?? 0) : 0
  const rows = await matching(liveGuests(ctx), typed)
    .select([
      'g.id',
      'g.name',
      'g.regularNumber',
      'g.vip',
      'g.blockedReason',
      'g.avoids',
      'g.note',
      'h.visits',
      'h.favourites',
    ])
    .orderBy((eb) => eb('g.regularNumber', '=', regular < 2 ** 31 ? regular : 0), 'desc')
    .orderBy('h.lastVisit', (o) => o.desc().nullsLast())
    .orderBy('g.name')
    .limit(8)
    .execute()
  const ids = rows.map((r) => r.id)
  const [phones, allergies] = [
    await phonesOf(ctx, ids),
    ctx.can('guests.health') ? await readAllergies(ctx, ids) : new Map(),
  ]
  // One after another: they share the transaction's one connection.
  const stamps = new Map<string, GuestCard['stamps']>()
  for (const id of ids) {
    const state = await loyaltyFor(ctx, id)
    stamps.set(
      id,
      state.stamps.map(({ name, nameAr, have, need }) => ({ name, nameAr, have, need })),
    )
  }
  const promises = await owedTo(ctx, ids)
  const children = await childrenOf(ctx, ids, ctx.can('guests.health'))
  return rows.map((row) => ({
    id: row.id,
    promises: promises.get(row.id) ?? [],
    children: children.get(row.id) ?? [],
    stamps: stamps.get(row.id) ?? [],
    name: row.name,
    regularNumber: String(row.regularNumber),
    phoneEnd: phones.get(row.id)?.[0]?.slice(-4) ?? null,
    vip: row.vip,
    blocked: row.blockedReason !== null,
    visits: row.visits ?? 0,
    avoids: row.avoids,
    allergies: allergies.get(row.id) ?? [],
    note: row.note,
    usual: usualOf(row.favourites),
  }))
}

export async function listGuests(
  ctx: Ctx,
  input: { q?: string; sort: 'recent' | 'name' | 'spend' | 'visits'; limit: number; cursor?: string },
  narrow: (query: GuestQuery) => GuestQuery,
): Promise<{ items: GuestSummary[]; nextCursor: string | null; total: number }> {
  const offset = Math.max(0, Number(input.cursor ?? 0) || 0)
  const filtered = narrow(matching(liveGuests(ctx), input.q ?? ''))
  const { total } = await filtered.select(sql<number>`count(*)::int`.as('total')).executeTakeFirstOrThrow()
  let query = summaryColumns(filtered)
  if (input.sort === 'name') query = query.orderBy('g.name')
  if (input.sort === 'spend') query = query.orderBy('h.monthlyFils', (o) => o.desc().nullsLast())
  if (input.sort === 'visits') query = query.orderBy('h.visits', (o) => o.desc().nullsLast())
  if (input.sort === 'recent') query = query.orderBy('h.lastVisit', (o) => o.desc().nullsLast())
  const rows = await query.orderBy('g.id', 'desc').offset(offset).limit(input.limit).execute()
  return {
    items: await toSummaries(ctx, rows),
    nextCursor: offset + rows.length < total ? String(offset + rows.length) : null,
    total,
  }
}

const NO_HABITS: Habits = {
  visits: 0,
  firstVisit: null,
  lastVisit: null,
  totalFils: 0,
  averageFils: 0,
  monthlyFils: 0,
  yearFils: 0,
  usualWeekday: null,
  usualHour: null,
  usualParty: null,
  usualBranchId: null,
  usualGapDays: null,
  regular: false,
  favourites: { food: [], drinks: [] },
  channels: [],
}

export async function habitsFor(ctx: Ctx, guestId: string): Promise<Habits> {
  const row = await ctx.tx
    .selectFrom('guests.habit')
    .selectAll()
    .where('guestId', '=', guestId)
    .executeTakeFirst()
  if (!row) return NO_HABITS
  return {
    ...row,
    favourites: row.favourites as Habits['favourites'],
    channels: Object.entries(row.channels as Record<string, number>)
      .map(([channel, times]) => ({ channel: channel as Habits['channels'][number]['channel'], times }))
      .sort((a, b) => b.times - a.times),
  }
}

export async function getProfile(ctx: Ctx, id: string): Promise<GuestProfile> {
  const guest = await requireGuest(ctx, id)
  const consents = await consentHistory(ctx, guest.id)
  const recent = await ctx.tx
    .selectFrom('guests.invoiceFact')
    .select(['invoiceId', 'issuedAt', 'soldAtBranchId as branchId', 'totalFils', 'lines'])
    .where('guestId', '=', guest.id)
    .orderBy('issuedAt', 'desc')
    .limit(10)
    .execute()
  const slip = await ctx.tx
    .selectFrom('guests.slip')
    .select(['id', 'lastVisit', 'usualDays', 'action'])
    .where('guestId', '=', guest.id)
    .where('returnedOn', 'is', null)
    .orderBy('lastVisit', 'desc')
    .executeTakeFirst()
  return {
    id: guest.id,
    regularNumber: String(guest.regularNumber),
    name: guest.name,
    phones: (await phonesOf(ctx, [guest.id])).get(guest.id) ?? [],
    language: guest.language as 'en' | 'ar',
    email: guest.email,
    birthday:
      guest.birthMonth && guest.birthDay
        ? { month: guest.birthMonth, day: guest.birthDay, year: guest.birthYear }
        : null,
    companyName: guest.companyName,
    trn: guest.trn,
    note: guest.note,
    tags: guest.tags,
    avoids: guest.avoids,
    vip: guest.vip,
    blockedReason: guest.blockedReason,
    allergies: ctx.can('guests.health') ? ((await readAllergies(ctx, [guest.id])).get(guest.id) ?? []) : null,
    marketing: currentConsent(consents).marketing,
    consents,
    habits: await habitsFor(ctx, guest.id),
    recent: recent.map((r) => ({
      invoiceId: r.invoiceId,
      at: r.issuedAt,
      branchId: r.branchId,
      totalFils: r.totalFils,
      items: (r.lines as { name: string; nameAr: string | null; qty: number; soldBy: string }[]).map((l) => ({
        name: l.name,
        nameAr: l.nameAr,
        qty: l.soldBy === 'weight' ? 1 : l.qty / 1000,
      })),
    })),
    slip: slip
      ? {
          id: slip.id,
          daysSince: Math.max(
            0,
            Math.round((Date.parse(localDate(ctx.now)) - Date.parse(slip.lastVisit)) / 86_400_000),
          ),
          usualDays: slip.usualDays,
          action: slip.action,
        }
      : null,
    createdAt: guest.createdAt as unknown as string,
  }
}
