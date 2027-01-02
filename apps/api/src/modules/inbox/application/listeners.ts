import type { EventPayload } from '@mubinflow/contracts'
import { normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { type EventHandler, on, onArrival } from '../../../platform/module.ts'
import { branchesRunHere } from '../../../platform/responsibility.ts'
import { guestContact } from '../../guests/index.ts'
import { manageLink } from '../../reservations/index.ts'
import { whenFor } from '../domain/texts.ts'
import { announce } from './outbox.ts'

type Booking = EventPayload<'reservations.booked'>
type Kind = 'booking_confirmed' | 'booking_changed' | 'booking_cancelled' | 'booking_reminder' | 'table_ready'

/** Keeps what was announced about a booking, for the call window. Returns what was known before. */
async function note(ctx: Ctx, r: Booking, status: 'booked' | 'arrived' | 'cancelled' | 'no_show') {
  const before = await ctx.tx
    .selectFrom('inbox.booking')
    .select(['at', 'partySize'])
    .where('id', '=', r.reservationId)
    .executeTakeFirst()
  const values = {
    phone: r.phone ? normalisePhone(r.phone) : null,
    guestId: r.guestId,
    name: r.name,
    at: r.at,
    partySize: r.partySize,
    allergies: r.allergies ?? [],
    status,
  }
  await ctx.tx
    .insertInto('inbox.booking')
    .values({ id: r.reservationId, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  await ctx.live('inbox')
  return before
}

const MINUTE = 60_000
const MOVES_TOLD_PER_DAY = 3

async function tell(ctx: Ctx, r: Booking, kind: Kind, dedupeKey: string, expiresAt: Date, perDay?: number) {
  if (!r.phone || expiresAt.getTime() <= ctx.now.getTime()) return
  const link =
    kind === 'booking_cancelled' || kind === 'table_ready' ? '' : await manageLink(ctx, r.reservationId)
  await announce(ctx, {
    kind,
    phone: r.phone,
    name: r.name,
    guestId: r.guestId,
    language: r.language,
    values: { ...whenFor(r.at, r.language), people: String(r.partySize), link },
    dedupeKey,
    expiresAt,
    perDay,
  })
}

const startsAt = (r: Booking) => new Date(r.at)

/** Orders a guest waits for, away from a table. */
const COLLECTED = new Set(['takeaway', 'phone', 'web'])

async function orderProgress(
  ctx: Ctx,
  order: { orderId: string; guestId: string | null; channel: string },
  change: { sent?: string[]; ready?: string[]; voided?: string },
) {
  if (!order.guestId || !COLLECTED.has(order.channel)) return
  await ctx.tx
    .insertInto('inbox.orderWait')
    .values({ id: order.orderId, companyId: ctx.companyId, branchId: ctx.branch, guestId: order.guestId })
    .onConflict((c) => c.column('id').doNothing())
    .execute()
  const row = await ctx.tx
    .selectFrom('inbox.orderWait')
    .select(['sent', 'ready', 'told'])
    .where('id', '=', order.orderId)
    .forUpdate()
    .executeTakeFirstOrThrow()
  const sent = [...new Set([...row.sent, ...(change.sent ?? [])])].filter((id) => id !== change.voided)
  const ready = [...new Set([...row.ready, ...(change.ready ?? [])])]
  // Events can come in any order, so it is decided from what is known in total.
  const complete = sent.length > 0 && sent.every((id) => ready.includes(id))
  await ctx.tx
    .updateTable('inbox.orderWait')
    .set({ sent, ready, told: row.told || complete })
    .where('id', '=', order.orderId)
    .execute()
  if (!complete || row.told) return
  const guest = await guestContact(ctx, { id: order.guestId })
  if (!guest?.phone) return
  await announce(ctx, {
    kind: 'order_ready',
    phone: guest.phone,
    name: guest.name,
    guestId: guest.id,
    language: guest.language,
    values: {},
    dedupeKey: `order_ready:${order.orderId}`,
    expiresAt: new Date(ctx.now.getTime() + 120 * MINUTE),
  })
}

export const listeners: EventHandler[] = [
  on('reservations.booked', 'inbox.confirm_booking', async (ctx, r) => {
    await note(ctx, r, 'booked')
    await tell(ctx, r, 'booking_confirmed', `booked:${r.reservationId}`, startsAt(r))
  }),
  on('reservations.changed', 'inbox.tell_change', async (ctx, r) => {
    const before = await note(ctx, r, 'booked')
    // Moving a party to another table is not news for the guest, unless the venue has something to say about it: the
    // message leads to their booking page, where the words are.
    const same = before && Date.parse(before.at) === Date.parse(r.at) && before.partySize === r.partySize
    if (same && !r.message) return
    const about = r.message ? `:${ctx.now.getTime()}` : ''
    await tell(
      ctx,
      r,
      'booking_changed',
      `changed:${r.reservationId}:${r.at}:${r.partySize}${about}`,
      startsAt(r),
      // A guest can move a booking as often as they like, and each move would be paid for. Words of the venue go.
      r.message ? undefined : MOVES_TOLD_PER_DAY,
    )
  }),
  on('reservations.cancelled', 'inbox.tell_cancellation', async (ctx, r, event) => {
    await note(ctx, r, 'cancelled')
    if (Date.parse(r.at) <= Date.parse(event.occurredAt)) return
    await tell(ctx, r, 'booking_cancelled', `cancelled:${r.reservationId}:${r.at}`, startsAt(r))
  }),
  on('reservations.reminder_due', 'inbox.remind', async (ctx, r, event) => {
    await tell(ctx, r, 'booking_reminder', `reminder:${r.reservationId}:${event.id}`, startsAt(r))
  }),
  on('reservations.table_ready', 'inbox.table_ready', async (ctx, r, event) => {
    const soon = new Date(Date.parse(event.occurredAt) + 30 * MINUTE)
    await tell(ctx, r, 'table_ready', `table_ready:${r.reservationId}:${event.id}`, soon)
  }),
  on('reservations.table_free', 'inbox.table_free', async (ctx, e) => {
    const expiresAt = new Date(e.at)
    if (expiresAt.getTime() <= ctx.now.getTime()) return
    await announce(ctx, {
      kind: 'table_free',
      phone: e.phone,
      name: e.name,
      guestId: null,
      language: e.language,
      values: { ...whenFor(e.at, e.language), people: String(e.partySize), link: e.link },
      dedupeKey: `table_free:${e.wantedId}`,
      expiresAt,
    })
  }),
  on('reservations.arrived', 'inbox.note_arrival', async (ctx, r) => {
    await note(ctx, r, 'arrived')
  }),
  // Written on the booking later: the card shows it, and the guest is not told anything.
  on('reservations.noted', 'inbox.note_allergies', async (ctx, r) => {
    await ctx.tx
      .updateTable('inbox.booking')
      .set({ allergies: r.allergies ?? [] })
      .where('id', '=', r.reservationId)
      .execute()
    await ctx.live('inbox')
  }),
  on('reservations.no_show', 'inbox.note_no_show', async (ctx, r) => {
    await note(ctx, r, 'no_show')
  }),

  on('ordering.lines_sent', 'inbox.order_sent', (ctx, e) =>
    orderProgress(ctx, e, { sent: e.lines.map((l) => l.lineId) }),
  ),
  on('ordering.lines_ready', 'inbox.order_ready', (ctx, e) => orderProgress(ctx, e, { ready: e.lineIds })),
  on('ordering.line_voided', 'inbox.order_line_voided', (ctx, e) =>
    orderProgress(ctx, e, { voided: e.line.lineId }),
  ),

  on('tax.invoice_issued', 'inbox.note_visit', async (ctx, invoice) => {
    if (!invoice.guestId) return
    const names = new Map(invoice.lines.map((l) => [l.name, { name: l.name, nameAr: l.nameAr }]))
    await ctx.tx
      .insertInto('inbox.visit')
      .values({
        id: invoice.id,
        companyId: ctx.companyId,
        branchId: invoice.branchId,
        guestId: invoice.guestId,
        at: invoice.issuedAt,
        items: json([...names.values()].slice(0, 6)),
      })
      .onConflict((c) => c.doNothing())
      .execute()
  }),

  on('guests.question_for_guest', 'inbox.ask_guest', async (ctx, q, event) => {
    const guest = await guestContact(ctx, { id: q.guestId })
    if (!guest?.phone) return
    await announce(ctx, {
      kind: q.kind,
      phone: guest.phone,
      name: guest.name,
      guestId: guest.id,
      language: guest.language,
      values: { link: q.link },
      dedupeKey: `question:${q.key}`,
      expiresAt: new Date(Date.parse(event.occurredAt) + 3 * 24 * 60 * MINUTE),
    })
  }),
  on('guests.created', 'inbox.link_guest', async (ctx, { guestId }) => {
    const guest = await guestContact(ctx, { id: guestId })
    if (!guest?.phone) return
    await ctx.tx
      .updateTable('inbox.thread')
      .set({ guestId })
      .where('phone', '=', guest.phone)
      .where('guestId', 'is', null)
      .where('branchId', 'in', await branchesRunHere(ctx))
      .execute()
  }),
  on('guests.merged', 'inbox.guests_merged', async (ctx, { fromId, intoId }) => {
    const here = await branchesRunHere(ctx)
    for (const table of ['inbox.thread', 'inbox.booking', 'inbox.visit', 'inbox.orderWait'] as const) {
      await ctx.tx
        .updateTable(table)
        .set({ guestId: intoId })
        .where('guestId', '=', fromId)
        .where('branchId', 'in', here)
        .execute()
    }
  }),
  // A guest who asked to be forgotten takes their conversations with them.
  on('guests.erased', 'inbox.guest_erased', async (ctx, { guestId }) => {
    const here = await branchesRunHere(ctx)
    const threads = await ctx.tx
      .selectFrom('inbox.thread')
      .select('id')
      .where('guestId', '=', guestId)
      .where('branchId', 'in', here)
      .execute()
    const ids = threads.map((t) => t.id)
    await ctx.tx.deleteFrom('inbox.message').where('threadId', 'in', ids).execute()
    await ctx.tx.deleteFrom('inbox.chat').where('id', 'in', ids).execute()
    await ctx.tx.deleteFrom('inbox.thread').where('id', 'in', ids).execute()
    for (const table of ['inbox.booking', 'inbox.visit', 'inbox.orderWait'] as const) {
      await ctx.tx.deleteFrom(table).where('guestId', '=', guestId).where('branchId', 'in', here).execute()
    }
    await ctx.live('inbox', { branchId: null })
  }),

  // Records from the other server: tell the screens.
  onArrival(['inbox.message', 'inbox.thread'], 'inbox.show_arrivals', async (ctx, { table, ids }) => {
    if (table === 'inbox.message') {
      const calls = await ctx.tx
        .selectFrom('inbox.message')
        .select('branchId')
        .where('id', 'in', ids)
        .where('channel', '=', 'call')
        .execute()
      for (const branchId of new Set(calls.map((c) => c.branchId)))
        await ctx.live('inbox.calls', { branchId })
    }
    await ctx.live('inbox', { branchId: null })
  }),
]
