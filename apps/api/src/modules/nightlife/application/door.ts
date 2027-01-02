import type { AdmitInput, DoorBoard, DoorReason, EntryInput, ListEntry } from '@mubinflow/contracts'
import { noNationalDress } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { addIdCheck, nightclubClosed } from '../../compliance/index.ts'
import { getBranch } from '../../identity/index.ts'
import { addDiscount, cancelOrder, openCovers, orderView } from '../../ordering/index.ts'
import { creditLeft, fits, headcount, pastCutoff, placesLeft } from '../domain/rules.ts'
import { movementsOf, viewEvents } from './events.ts'
import { creditReason, drinksFils, notForCredit } from './follow.ts'
import { guestPhone } from './privacy.ts'
import {
  type EventRow,
  eventRow,
  minimumAge,
  openBill,
  openCheckOf,
  readSettings,
  tonight,
  tradingDay,
} from './shared.ts'
import { carryDoorId } from './wristband.ts'

type Admit = z.output<typeof AdmitInput>

/** The night's number, or the licence's when that is lower. */
export async function allowedInside(ctx: Ctx, capacity: number): Promise<number> {
  const { licensedInside } = await readSettings(ctx)
  return licensedInside > 0 ? Math.min(capacity, licensedInside) : capacity
}

/** Told once a night, when nine places of ten are taken. */
async function warnIfNearlyFull(ctx: Ctx, eventId: string, inside: number, allowed: number): Promise<void> {
  if (inside * 10 < allowed * 9) return
  await ctx.notify({
    kind: 'nightlife.crowd',
    severity: 'warning',
    permission: 'nightlife.manage',
    params: { inside, allowed },
    link: '/pos/door',
    dedupeKey: `nightlife.crowd:${eventId}`,
  })
}

/** One door at a time for one night, so that capacity and wristbands hold with several phones. */
const lockDoor = (ctx: Ctx, eventId: string) => ctx.lock(`nightlife.door:${eventId}`)

async function openNight(ctx: Ctx, eventId: string): Promise<EventRow> {
  const event = await eventRow(ctx, eventId)
  if (event.status !== 'published') throw conflict('event_not_published', 'This night is not published')
  if (event.businessDate !== (await tradingDay(ctx))) {
    throw conflict('not_tonight', 'This night is not tonight')
  }
  if (await nightclubClosed(ctx, event.businessDate)) {
    throw conflict('ramadan_closed', 'Nightclubs are closed in Ramadan')
  }
  return event
}

export async function listEntries(ctx: Ctx, eventId: string): Promise<ListEntry[]> {
  await eventRow(ctx, eventId)
  const rows = await ctx.tx
    .selectFrom('nightlife.listEntry as e')
    .leftJoin('nightlife.promoter as p', 'p.id', 'e.promoterId')
    .leftJoin('nightlife.doorBill as b', (join) =>
      join.onRef('b.entryId', '=', 'e.id').on('b.kind', '=', 'ticket'),
    )
    .selectAll('e')
    .select(['p.name as promoterName', 'b.checkId', 'b.paidAt'])
    .where('e.eventId', '=', eventId)
    .orderBy('e.name')
    .execute()
  const arrived = await ctx.tx
    .selectFrom('nightlife.admission')
    .select(['entryId', 'people'])
    .where('eventId', '=', eventId)
    .where('direction', '=', 'in')
    .where('reentry', '=', false)
    .where('entryId', 'is not', null)
    .execute()
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as ListEntry['kind'],
    name: r.name,
    phone: guestPhone(ctx, r.phone),
    plusOnes: r.plusOnes,
    promoter: r.promoterName,
    cutoffAt: r.cutoffAt,
    late: pastCutoff(r.cutoffAt, ctx.now),
    note: r.note,
    paysCover: r.paysCover,
    paid: r.kind === 'ticket' ? r.paidAt !== null : false,
    checkId: r.paidAt === null ? r.checkId : null,
    arrived: arrived.filter((a) => a.entryId === r.id).reduce((s, a) => s + a.people, 0),
    status: r.status as ListEntry['status'],
  }))
}

export async function knownPromoter(ctx: Ctx, id: string | null | undefined): Promise<void> {
  if (!id) return
  const known = await ctx.tx
    .selectFrom('nightlife.promoter')
    .select('id')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!known) throw notFound('Promoter')
}

export async function addEntry(
  ctx: Ctx,
  eventId: string,
  input: z.output<typeof EntryInput>,
): Promise<{ id: string; checkId: string | null }> {
  const event = await eventRow(ctx, eventId)
  if (event.status === 'cancelled') throw conflict('event_cancelled', 'This night was called off')
  await knownPromoter(ctx, input.promoterId)
  // No ticket is sold before the night is published, which is when its permits are looked at.
  if (input.kind === 'ticket' && event.status !== 'published') {
    throw conflict('event_not_published', 'This night is not published')
  }
  const id = ctx.newId()
  await ctx.tx
    .insertInto('nightlife.listEntry')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      kind: input.kind,
      name: input.name,
      phone: input.phone || null,
      plusOnes: input.plusOnes,
      promoterId: input.promoterId ?? null,
      cutoffAt: input.cutoffAt ?? null,
      note: input.note || null,
      paysCover: input.paysCover,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  let checkId: string | null = null
  if (input.kind === 'ticket') {
    if (!event.ticketed) throw invalid('not_ticketed', 'This night sells no tickets')
    const people = 1 + input.plusOnes
    const bill = await openBill(ctx, input.name, people, event.coverFils)
    await ctx.tx
      .insertInto('nightlife.doorBill')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        eventId,
        entryId: id,
        kind: 'ticket',
        orderId: bill.orderId,
        checkId: bill.checkId,
        name: input.name,
        people,
        amountFils: bill.amountFils,
        createdAt: ctx.now.toISOString(),
      })
      .execute()
    checkId = bill.checkId
  }
  await ctx.audit('nightlife.listed', {
    entity: 'event',
    entityId: eventId,
    details: { name: input.name, people: 1 + input.plusOnes, kind: input.kind },
  })
  await ctx.live('nightlife', { id: eventId })
  return { id, checkId }
}

/** Somebody comes off the list. A ticket nobody paid for takes its bill with it. */
export async function cancelEntry(ctx: Ctx, id: string): Promise<void> {
  const entry = await ctx.tx
    .updateTable('nightlife.listEntry')
    .set({ status: 'cancelled' })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .returning(['eventId', 'name'])
    .executeTakeFirst()
  if (!entry) throw notFound('Guest')
  const unpaid = await ctx.tx
    .selectFrom('nightlife.doorBill')
    .select(['id', 'orderId'])
    .where('entryId', '=', id)
    .where('kind', '=', 'ticket')
    .where('paidAt', 'is', null)
    .executeTakeFirst()
  if (unpaid) {
    await cancelOrder(ctx, unpaid.orderId, { reason: 'Ticket cancelled', made: false })
    await ctx.tx.deleteFrom('nightlife.doorBill').where('id', '=', unpaid.id).execute()
  }
  await ctx.audit('nightlife.unlisted', {
    entity: 'event',
    entityId: entry.eventId,
    details: { name: entry.name },
  })
  await ctx.live('nightlife', { id: entry.eventId })
}

const wristbandMoves = (ctx: Ctx, eventId: string, wristband: string) =>
  ctx.tx
    .selectFrom('nightlife.admission')
    .select(['direction', 'people', 'reentry'])
    .where('eventId', '=', eventId)
    .where('wristband', '=', wristband)
    .execute()

async function entryFor(ctx: Ctx, eventId: string, input: Admit) {
  if (!input.entryId) return null
  const entry = await ctx.tx
    .selectFrom('nightlife.listEntry')
    .selectAll()
    .where('id', '=', input.entryId)
    .where('eventId', '=', eventId)
    .executeTakeFirst()
  if (!entry) throw notFound('Guest')
  if (entry.status === 'cancelled') throw conflict('entry_cancelled', 'This guest was taken off the list')
  // Somebody who was already in comes back with their wristband, whatever the list says now.
  if (input.reentry) return entry
  if (entry.kind === 'guest' && pastCutoff(entry.cutoffAt, ctx.now)) {
    // The list closed for them: a manager may still let them in.
    await ctx.allow('nightlife.manage')
  }
  if (entry.kind === 'ticket') {
    const unpaid = await ctx.tx
      .selectFrom('nightlife.doorBill')
      .select('id')
      .where('entryId', '=', entry.id)
      .where('paidAt', 'is', null)
      .executeTakeFirst()
    if (unpaid) throw conflict('ticket_unpaid', 'The ticket is not paid yet')
  }
  const { arrived } = await ctx.tx
    .selectFrom('nightlife.admission')
    .select((eb) => eb.fn.coalesce(eb.fn.sum<number>('people'), eb.lit(0)).as('arrived'))
    .where('entryId', '=', entry.id)
    .where('direction', '=', 'in')
    .where('reentry', '=', false)
    .executeTakeFirstOrThrow()
  if (input.people > placesLeft(entry.plusOnes, Number(arrived))) {
    throw conflict('list_full', 'Their places on the list are used')
  }
  return entry
}

export async function admit(ctx: Ctx, eventId: string, input: Admit) {
  await lockDoor(ctx, eventId)
  const event = await openNight(ctx, eventId)
  const inside = headcount(await movementsOf(ctx, eventId))
  const done = await ctx.tx
    .selectFrom('nightlife.admission as a')
    .leftJoin('nightlife.doorBill as b', 'b.id', 'a.doorBillId')
    .select(['a.creditFils', 'b.checkId'])
    .where('a.id', '=', input.admissionId)
    .where('a.eventId', '=', eventId)
    .executeTakeFirst()
  // The same tap sent twice.
  if (done)
    return {
      inside,
      capacity: await allowedInside(ctx, event.capacity),
      checkId: done.checkId,
      creditFils: done.creditFils,
    }

  const wristband = input.wristband || null
  const moves = wristband ? await wristbandMoves(ctx, eventId, wristband) : []
  if (input.reentry) {
    if (!wristband) throw invalid('wristband_needed', 'Enter the wristband number')
    const first = firstOf(moves)
    if (first === 0) throw conflict('wristband_unknown', 'Nobody came in with this wristband')
    if (headcount(moves as never) + input.people > first) {
      throw conflict('already_inside', 'They are already inside')
    }
  } else if (moves.some((m) => m.direction === 'in' && !m.reentry)) {
    throw conflict('wristband_used', 'This wristband number is already in use tonight')
  }

  // Somebody who comes back was checked when they first came in.
  if (!input.reentry && !input.idDocument && (await minimumAge(ctx, event.businessDate)) !== null) {
    if ((await readSettings(ctx)).requireId) {
      throw invalid('id_required', 'Choose the ID you saw before letting them in')
    }
  }
  const entry = await entryFor(ctx, eventId, input)
  const allowed = await allowedInside(ctx, event.capacity)
  if (!fits(inside, input.people, allowed)) {
    throw conflict('at_capacity', 'The venue is full', { inside, capacity: allowed })
  }

  const charge =
    !input.reentry &&
    input.charge &&
    event.coverFils > 0 &&
    (!entry || (entry.kind === 'guest' && entry.paysCover))
  let bill: { id: string; checkId: string } | null = null
  if (charge) {
    const opened = await openBill(ctx, entry?.name ?? wristband ?? event.name, input.people, event.coverFils)
    bill = { id: ctx.newId(), checkId: opened.checkId }
    await ctx.tx
      .insertInto('nightlife.doorBill')
      .values({
        id: bill.id,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        eventId,
        entryId: entry?.id ?? null,
        kind: 'cover',
        orderId: opened.orderId,
        checkId: opened.checkId,
        name: entry?.name ?? wristband ?? '',
        people: input.people,
        amountFils: opened.amountFils,
        createdAt: ctx.now.toISOString(),
      })
      .execute()
  }
  const credit = !input.reentry && (charge || entry?.kind === 'ticket') ? event.creditFils * input.people : 0
  // Credit is found by the wristband: without its number the guest would pay for drinks they can never have.
  if (credit > 0 && !wristband) {
    throw invalid('wristband_needed', 'Enter the wristband number')
  }
  await ctx.tx
    .insertInto('nightlife.admission')
    .values({
      id: input.admissionId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      entryId: entry?.id ?? null,
      direction: 'in',
      people: input.people,
      reentry: input.reentry,
      wristband,
      creditFils: credit,
      doorBillId: bill?.id ?? null,
      // Only an ID that was seen, and only where the night asks for an age.
      idAge: input.idDocument ? await minimumAge(ctx, event.businessDate) : null,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
  if (input.idDocument) {
    await addIdCheck(ctx, {
      kind: 'alcohol',
      outcome: 'passed',
      document: input.idDocument,
      reason: null,
      orderRef: null,
    })
  }
  await warnIfNearlyFull(ctx, eventId, inside + input.people, allowed)
  await ctx.live('nightlife', { id: eventId })
  return {
    inside: inside + input.people,
    capacity: allowed,
    checkId: bill?.checkId ?? null,
    creditFils: credit,
  }
}

const firstOf = (moves: { direction: string; people: number; reentry: boolean }[]) =>
  moves.filter((m) => m.direction === 'in' && !m.reentry).reduce((s, m) => s + m.people, 0)

export async function exit(
  ctx: Ctx,
  eventId: string,
  input: { exitId: string; people: number; wristband?: string | null | undefined },
) {
  await lockDoor(ctx, eventId)
  await openNight(ctx, eventId)
  const inside = headcount(await movementsOf(ctx, eventId))
  const done = await ctx.tx
    .selectFrom('nightlife.admission')
    .select('id')
    .where('id', '=', input.exitId)
    .where('eventId', '=', eventId)
    .executeTakeFirst()
  if (done) return { inside }
  const wristband = input.wristband || null
  if (wristband && headcount((await wristbandMoves(ctx, eventId, wristband)) as never) < input.people) {
    throw conflict('not_inside', 'Nobody with this wristband is inside')
  }
  if (input.people > inside) throw conflict('not_inside', 'There are not that many inside')
  await ctx.tx
    .insertInto('nightlife.admission')
    .values({
      id: input.exitId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      direction: 'out',
      people: input.people,
      wristband,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
  await ctx.live('nightlife', { id: eventId })
  return { inside: inside - input.people }
}

export async function refuse(
  ctx: Ctx,
  eventId: string,
  input: {
    entryId?: string | null | undefined
    name?: string | null | undefined
    people: number
    reason: DoorReason
  },
): Promise<void> {
  await openNight(ctx, eventId)
  if (input.entryId) {
    const known = await ctx.tx
      .selectFrom('nightlife.listEntry')
      .select('id')
      .where('id', '=', input.entryId)
      .where('eventId', '=', eventId)
      .executeTakeFirst()
    if (!known) throw notFound('Guest')
  }
  await ctx.tx
    .insertInto('nightlife.refusal')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      entryId: input.entryId ?? null,
      name: input.name || null,
      people: input.people,
      reason: input.reason,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
    })
    .execute()
  // The record inspectors ask for: a refusal because of age or drink is also an ID check.
  if (['under_age', 'no_id', 'intoxicated'].includes(input.reason)) {
    await addIdCheck(ctx, {
      kind: 'alcohol',
      outcome: 'refused',
      document: 'none',
      reason: input.reason as 'under_age' | 'no_id' | 'intoxicated',
      orderRef: null,
    })
  }
  // The log cannot be erased, so it does not name the person.
  await ctx.audit('nightlife.refused', {
    entity: 'event',
    entityId: eventId,
    details: { reason: input.reason, people: input.people },
  })
  await ctx.live('nightlife', { id: eventId })
}

export async function doorBoard(ctx: Ctx): Promise<DoorBoard> {
  const row = await tonight(ctx)
  const businessDay = await tradingDay(ctx)
  if (!row) {
    return {
      event: null,
      businessDay,
      entries: [],
      refused: 0,
      allowed: 0,
      coversOnBills: 0,
      unpaid: [],
      minAge: null,
      noNationalDress: false,
    }
  }
  const [event] = await viewEvents(ctx, [row])
  const refused = await ctx.tx
    .selectFrom('nightlife.refusal')
    .select('people')
    .where('eventId', '=', row.id)
    .execute()
  const unpaid = await ctx.tx
    .selectFrom('nightlife.doorBill as b')
    .leftJoin('nightlife.listEntry as e', 'e.id', 'b.entryId')
    .select(['b.checkId', 'b.name', 'b.amountFils', 'b.kind'])
    .where('b.eventId', '=', row.id)
    .where('b.paidAt', 'is', null)
    // A guest buying online pays on their own phone: nothing for the door to collect.
    .where('e.requestId', 'is', null)
    .orderBy('b.createdAt')
    .execute()
  return {
    event: event ?? null,
    businessDay,
    entries: (await listEntries(ctx, row.id)).filter((e) => e.status === 'listed'),
    refused: refused.reduce((s, r) => s + r.people, 0),
    allowed: await allowedInside(ctx, row.capacity),
    coversOnBills: await openCovers(ctx),
    unpaid: unpaid.map(({ kind, ...u }) => ({ ...u, letIn: kind === 'cover' })),
    minAge: event?.minAge ?? null,
    noNationalDress:
      noNationalDress((await getBranch(ctx, ctx.branch)).emirate, businessDay) && !!event?.minAge,
  }
}

/** What the wristband was given at the door and has not used, counting only entries that are paid. */
export async function creditOf(ctx: Ctx, wristband: string) {
  const event = await tonight(ctx)
  if (!event) throw conflict('no_night', 'There is no night on tonight')
  const given = await ctx.tx
    .selectFrom('nightlife.admission as a')
    .leftJoin('nightlife.doorBill as b', 'b.id', 'a.doorBillId')
    .select(['a.creditFils', 'a.doorBillId', 'b.paidAt'])
    .where('a.eventId', '=', event.id)
    .where('a.wristband', '=', wristband)
    .execute()
  if (given.length === 0) throw conflict('wristband_unknown', 'Nobody came in with this wristband')
  const used = await ctx.tx
    .selectFrom('nightlife.creditUse')
    .select('amountFils')
    .where('eventId', '=', event.id)
    .where('wristband', '=', wristband)
    .execute()
  const total = given.filter((g) => !g.doorBillId || g.paidAt !== null).reduce((s, g) => s + g.creditFils, 0)
  return {
    eventId: event.id,
    leftFils: creditLeft(
      total,
      used.reduce((s, u) => s + u.amountFils, 0),
    ),
  }
}

export async function useCredit(ctx: Ctx, orderId: string, wristband: string) {
  // Two bars cannot spend the same credit.
  await ctx.lock(`nightlife.credit:${wristband}`)
  const { eventId, leftFils } = await creditOf(ctx, wristband)
  if (leftFils === 0) throw conflict('no_credit', 'There is no credit left on this wristband')
  const view = await orderView(ctx, orderId)
  if (!openCheckOf(view) || view.openFils <= 0) {
    throw conflict('nothing_to_pay', 'There is nothing to pay on this bill')
  }
  const before = view.discounts.find((d) => d.lineId === null)
  if (before && before.kind !== 'amount') {
    throw conflict('discount_in_the_way', 'Remove the discount on the whole order first')
  }
  // The credit is for drinks: food and anything else on the bill is paid as usual.
  const used = Math.min(
    leftFils,
    view.openFils,
    drinksFils(view, await notForCredit(ctx, view)) - (before?.value ?? 0),
  )
  if (used <= 0) throw conflict('credit_for_drinks', 'Entry credit is for drinks')
  await addDiscount(
    ctx,
    orderId,
    { lineId: null, kind: 'amount', value: (before?.value ?? 0) + used, reason: creditReason(wristband) },
    // The guest paid for it at the door, so it is not the staff member's discount to be limited.
    { paidFor: true },
  )
  await ctx.tx
    .insertInto('nightlife.creditUse')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId,
      wristband,
      orderId,
      amountFils: used,
      at: ctx.now.toISOString(),
    })
    .execute()
  await carryDoorId(ctx, orderId, wristband)
  await ctx.audit('nightlife.credit_used', {
    entity: 'order',
    entityId: orderId,
    details: { wristband, amountFils: used },
  })
  await ctx.live('nightlife', { id: eventId })
  return { usedFils: used, leftFils: leftFils - used }
}
