import type { EventDetail, EventInput, NightEvent, Permit, PromoterInput } from '@mubinflow/contracts'
import { performersNeeded } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { eventPermitNumbers, eventReadiness } from '../../compliance/index.ts'
import { getBranch } from '../../identity/index.ts'
import { headcount, type Movement } from '../domain/rules.ts'
import { performersOf } from './performers.ts'
import { type EventRow, eventRow, minimumAge, tradingDay } from './shared.ts'

/** What a performer or a promoter is paid is for those who plan nights or read their figures. */
const seesPay = (ctx: Ctx) => ctx.can('nightlife.manage') || ctx.can('nightlife.reports')

const asEvent = (
  ctx: Ctx,
  row: EventRow,
  minAge: number | null,
  inside: number,
  listed: number,
): NightEvent => ({
  id: row.id,
  date: row.businessDate,
  name: row.name,
  nameAr: row.nameAr,
  doorsAt: row.doorsAt,
  capacity: row.capacity,
  entertainment: row.entertainment,
  special: row.special,
  ticketed: row.ticketed,
  coverFils: row.coverFils,
  creditFils: row.creditFils,
  feeFils: seesPay(ctx) ? row.feeFils : 0,
  promoFils: seesPay(ctx) ? row.promoFils : 0,
  status: row.status as NightEvent['status'],
  minAge,
  inside,
  listed,
})

export async function movementsOf(ctx: Ctx, eventId: string): Promise<Movement[]> {
  const rows = await ctx.tx
    .selectFrom('nightlife.admission')
    .select(['direction', 'people', 'reentry'])
    .where('eventId', '=', eventId)
    .execute()
  return rows as Movement[]
}

export async function viewEvents(ctx: Ctx, rows: readonly EventRow[]): Promise<NightEvent[]> {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const moves = await ctx.tx
    .selectFrom('nightlife.admission')
    .select(['eventId', 'direction', 'people', 'reentry'])
    .where('eventId', 'in', ids)
    .execute()
  const listed = await ctx.tx
    .selectFrom('nightlife.listEntry')
    .select(['eventId', 'plusOnes'])
    .where('eventId', 'in', ids)
    .where('status', '=', 'listed')
    .execute()
  const out: NightEvent[] = []
  for (const row of rows) {
    out.push(
      asEvent(
        ctx,
        row,
        await minimumAge(ctx, row.businessDate),
        headcount(moves.filter((m) => m.eventId === row.id) as Movement[]),
        listed.filter((e) => e.eventId === row.id).reduce((s, e) => s + 1 + e.plusOnes, 0),
      ),
    )
  }
  return out
}

export async function listEvents(ctx: Ctx): Promise<NightEvent[]> {
  const rows = await ctx.tx
    .selectFrom('nightlife.event')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('businessDate', 'desc')
    .orderBy('doorsAt', 'desc')
    .limit(200)
    .execute()
  return viewEvents(ctx, rows)
}

/** What the law asks for before this night. A missing permit for the show or the event stops publishing. */
async function permitsOf(ctx: Ctx, row: EventRow): Promise<Permit[]> {
  const { needed } = await eventReadiness(ctx, {
    date: row.businessDate,
    // Event and ticketing permits are held under the event's name.
    ...(row.special || row.ticketed ? { name: row.name } : {}),
    ticketed: row.ticketed,
  })
  return needed
    .filter((n) => row.entertainment || !n.ruleKey.startsWith('entertainment_'))
    .filter(
      (n) => row.special || !(n.ruleKey.startsWith('event_permit') || n.ruleKey === 'licence_before_event'),
    )
    .map((n) => ({
      title: n.title,
      number: n.number,
      ready: n.ready,
      applyBy: n.applyBy,
      // Licences of the venue itself are watched by compliance and stop sales there. Here they only warn.
      blocks:
        n.ruleKey.startsWith('entertainment_') ||
        n.ruleKey.startsWith('event_permit') ||
        n.ruleKey === 'licence_before_event' ||
        n.ruleKey === 'nightclub_ramadan' ||
        n.ruleKey === 'ticketing_permit',
    }))
}

export async function eventDetail(ctx: Ctx, id: string): Promise<EventDetail> {
  const row = await eventRow(ctx, id)
  const [event] = await viewEvents(ctx, [row])
  const numbers = await eventPermitNumbers(ctx)
  return {
    event: event as NightEvent,
    permits: await permitsOf(ctx, row),
    performers: await performersOf(ctx, id),
    performersNeeded: await needsPerformers(ctx, row),
    permitNumber: numbers.get(row.name.toLowerCase()) ?? null,
  }
}

const needsPerformers = async (ctx: Ctx, row: EventRow) =>
  performersNeeded((await getBranch(ctx, ctx.branch)).emirate, row)

const columns = (input: EventInput) => {
  if (input.creditFils > input.coverFils && input.coverFils > 0) {
    throw invalid('credit_over_cover', 'Drink credit cannot be more than the cover charge')
  }
  const { date, nameAr, ...rest } = input
  return { ...rest, businessDate: date, nameAr: nameAr || null }
}

export async function createEvent(ctx: Ctx, input: EventInput): Promise<string> {
  if (input.date < (await tradingDay(ctx))) throw invalid('date_past', 'That day is over')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('nightlife.event')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      ...columns(input),
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('nightlife.event_planned', {
    entity: 'event',
    entityId: id,
    details: { name: input.name, date: input.date },
  })
  await ctx.live('nightlife', { id })
  return id
}

export async function updateEvent(ctx: Ctx, id: string, input: EventInput): Promise<void> {
  const row = await eventRow(ctx, id, true)
  if (row.status === 'cancelled') throw conflict('event_cancelled', 'This night was called off')
  const needsNewLook =
    row.businessDate !== input.date ||
    row.name !== input.name ||
    (!row.entertainment && input.entertainment) ||
    (!row.special && input.special) ||
    (!row.ticketed && input.ticketed)
  if (row.businessDate !== input.date && (await movementsOf(ctx, id)).length > 0) {
    throw conflict('night_started', 'People have already come in on this night')
  }
  await ctx.tx
    .updateTable('nightlife.event')
    .set({ ...columns(input), ...(needsNewLook ? { status: 'draft' } : {}) })
    .where('id', '=', id)
    .execute()
  await ctx.audit('nightlife.event_changed', { entity: 'event', entityId: id, details: { name: input.name } })
  await ctx.live('nightlife', { id })
}

export async function publishEvent(ctx: Ctx, id: string): Promise<void> {
  const row = await eventRow(ctx, id, true)
  if (row.status === 'published') return
  if (row.status === 'cancelled') throw conflict('event_cancelled', 'This night was called off')
  const missing = (await permitsOf(ctx, row)).filter((p) => p.blocks && !p.ready)
  if (missing.length > 0) {
    throw conflict('permit_missing', 'A permit for this night is missing', {
      permits: missing.map((p) => p.title),
    })
  }
  if ((await needsPerformers(ctx, row)) && (await performersOf(ctx, id)).length === 0) {
    throw conflict('performer_missing', 'Record who performs before publishing this night')
  }
  await ctx.tx.updateTable('nightlife.event').set({ status: 'published' }).where('id', '=', id).execute()
  await ctx.audit('nightlife.event_published', { entity: 'event', entityId: id, details: { name: row.name } })
  await ctx.live('nightlife', { id })
}

export async function cancelEvent(ctx: Ctx, id: string): Promise<void> {
  const row = await eventRow(ctx, id, true)
  await ctx.tx.updateTable('nightlife.event').set({ status: 'cancelled' }).where('id', '=', id).execute()
  await ctx.audit('nightlife.event_cancelled', { entity: 'event', entityId: id, details: { name: row.name } })
  await ctx.live('nightlife', { id })
}

export async function listPromoters(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('nightlife.promoter')
    .select(['id', 'name', 'kind', 'perGuestFils', 'spendBp', 'active'])
    .where('branchId', '=', ctx.branch)
    .orderBy('name')
    .execute()
  const pay = seesPay(ctx)
  return rows.map((r) => ({
    ...r,
    kind: r.kind as 'promoter' | 'host',
    perGuestFils: pay ? r.perGuestFils : 0,
    spendBp: pay ? r.spendBp : 0,
  }))
}

export async function savePromoter(ctx: Ctx, input: PromoterInput): Promise<string> {
  const { id: existing, ...values } = input
  if (existing) {
    const updated = await ctx.tx
      .updateTable('nightlife.promoter')
      .set(values)
      .where('id', '=', existing)
      .where('branchId', '=', ctx.branch)
      .returning('id')
      .executeTakeFirst()
    if (!updated) throw notFound('Promoter')
  }
  const id = existing ?? ctx.newId()
  if (!existing) {
    await ctx.tx
      .insertInto('nightlife.promoter')
      .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
      .execute()
  }
  await ctx.audit('nightlife.promoter_saved', {
    entity: 'promoter',
    entityId: id,
    details: { name: input.name },
  })
  await ctx.live('nightlife')
  return id
}
