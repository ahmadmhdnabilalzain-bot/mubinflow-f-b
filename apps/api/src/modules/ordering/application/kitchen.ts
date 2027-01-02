import type {
  EventPayload,
  KitchenBoard,
  KitchenState,
  PrepArea,
  Station,
  Ticket,
  TicketLine,
} from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { dueBy, nextState, stationFor } from '../domain/kitchen.ts'
import { announce } from './practice.ts'
import { checkServing } from './serving.ts'
import { readSettings } from './settings.ts'
import { about, guestOf, tableIdsOf, tableNames, touched } from './shared.ts'
import {
  assertInCharge,
  knownAllergies,
  type LineRow,
  lockOrder,
  type OrderRow,
  optionsOf,
  partsOf,
} from './state.ts'

export async function listStations(ctx: Ctx): Promise<Station[]> {
  const rows = await ctx.tx
    .selectFrom('ordering.station')
    .select(['id', 'name', 'nameAr', 'areas', 'printer', 'backupPrinter'])
    .where('branchId', '=', ctx.branch)
    .where('archivedAt', 'is', null)
    .orderBy('position')
    .orderBy('id')
    .execute()
  return rows.map((r) => ({ ...r, areas: r.areas as PrepArea[] }))
}

type SoldItem = EventPayload<'ordering.lines_sent'>['lines'][number]

/** What stock needs to know about a line: the item, and for a set menu each dish in it. */
export function soldItems(line: LineRow): SoldItem[] {
  const options = (list: { optionId: string | null; qty: number }[]) =>
    list.flatMap((o) => (o.optionId ? [{ optionId: o.optionId, qty: o.qty }] : []))
  return [
    { lineId: line.id, menuItemId: line.menuItemId, qty: line.qty, options: options(optionsOf(line)) },
    ...partsOf(line).map((p, i) => ({
      lineId: line.id,
      part: i + 1,
      menuItemId: p.menuItemId,
      qty: line.qty,
      options: options(p.options),
    })),
  ]
}

const plainOptions = (list: { name: string; nameAr: string | null; qty: number }[]) =>
  list.map(({ name, nameAr, qty }) => ({ name, nameAr, qty }))

/** What has to be made for a line, and where. A set menu is made dish by dish. */
function dishesOf(line: LineRow) {
  const parts = partsOf(line)
  if (parts.length === 0) {
    return [
      {
        line,
        name: line.name,
        nameAr: line.nameAr,
        setName: null as string | null,
        area: line.prepArea as PrepArea,
        prepMinutes: line.prepMinutes,
        options: plainOptions(optionsOf(line)),
      },
    ]
  }
  return parts.map((p) => ({
    line,
    name: p.name,
    nameAr: p.nameAr,
    setName: line.name,
    area: p.prepArea as PrepArea,
    prepMinutes: p.prepMinutes,
    options: plainOptions([...optionsOf(line), ...p.options]),
  }))
}

/**
 * Sends unsent lines to their stations, one ticket per station and course. Held courses wait to be fired;
 * a pre-order waits until it is time to cook it.
 */
export async function sendLines(
  ctx: Ctx,
  order: OrderRow,
  lines: readonly LineRow[],
  options: { holdCourses?: readonly number[]; rush?: boolean; paid?: boolean } = {},
): Promise<void> {
  if (lines.length === 0) return
  // The one way into the kitchen, so an order that waits for payment cannot slip in by another door.
  if (order.payBy && !options.paid) {
    throw conflict('waiting_for_payment', 'This order goes to the kitchen once it is paid')
  }
  await checkServing(ctx, order, order.channel, lines)
  const stations = await listStations(ctx)
  const { releaseLeadMinutes } = await readSettings(ctx)
  const releaseAt = order.dueAt
    ? new Date(Date.parse(order.dueAt) - releaseLeadMinutes * 60_000).toISOString()
    : null
  const later = releaseAt && releaseAt > ctx.now.toISOString() ? releaseAt : null
  const dishes = lines.flatMap(dishesOf).filter((d) => d.area !== 'none')
  const groups = Map.groupBy(dishes, (d) => `${stationFor(d.area, stations) ?? ''}:${d.line.course}`)
  const now = ctx.now.toISOString()
  const fired: string[] = []
  for (const group of groups.values()) {
    const first = group[0]
    if (!first) continue
    const held = later !== null || (options.holdCourses ?? []).includes(first.line.course)
    const ticketId = ctx.newId()
    const prep = group.flatMap((d) => d.prepMinutes ?? [])
    await ctx.tx
      .insertInto('ordering.ticket')
      .values({
        id: ticketId,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId: order.id,
        stationId: stationFor(first.area, stations),
        course: first.line.course,
        state: held ? 'held' : 'new',
        rush: options.rush ?? false,
        prepMinutes: prep.length ? Math.max(...prep) : null,
        sentAt: now,
        releaseAt: later,
        firedAt: held ? null : now,
      })
      .execute()
    if (!held) fired.push(ticketId)
    await ctx.tx
      .insertInto('ordering.ticketLine')
      .values(
        group.map((d, position) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: ctx.branch,
          ticketId,
          lineId: d.line.id,
          position: d.line.position * 100 + position,
          name: d.name,
          nameAr: d.nameAr,
          setName: d.setName,
          options: json(d.options),
        })),
      )
      .execute()
  }
  const ids = lines.map((l) => l.id)
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({ state: 'sent', sentAt: now })
    .where('id', 'in', ids)
    .execute()
  const tables = await tableIdsOf(ctx, order.id)
  const sent = { ...about(order, tables), lines: lines.flatMap(soldItems) }
  await announce(ctx, order, 'ordering.lines_sent', sent)
  if (fired.length) {
    await announce(ctx, order, 'ordering.tickets_fired', { orderId: order.id, ticketIds: fired })
  }
  await ctx.audit('ordering.sent', {
    entity: 'order',
    entityId: order.id,
    details: {
      number: order.number,
      items: lines.map((l) => ({ name: l.name, qty: l.qty })),
      held: options.holdCourses ?? [],
    },
  })
  await ctx.live('ordering', { id: order.id })
}

/** Starts held tickets now, or sets them to start by themselves in a while. */
export async function fireHeld(
  ctx: Ctx,
  order: OrderRow,
  input: { course?: number | undefined; inMinutes?: number | undefined },
): Promise<void> {
  let query = ctx.tx
    .updateTable('ordering.ticket')
    .set(
      input.inMinutes
        ? { releaseAt: new Date(ctx.now.getTime() + input.inMinutes * 60_000).toISOString() }
        : { state: 'new', firedAt: ctx.now.toISOString(), releaseAt: null },
    )
    .where('orderId', '=', order.id)
    .where('state', '=', 'held')
  if (input.course !== undefined) query = query.where('course', '=', input.course)
  const fired = await query.returning('id').execute()
  if (fired.length === 0) throw conflict('nothing_held', 'Nothing is being held')
  if (!input.inMinutes) {
    const ticketIds = fired.map((t) => t.id)
    await announce(ctx, order, 'ordering.tickets_fired', { orderId: order.id, ticketIds })
  }
  await ctx.audit('ordering.fired', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number, course: input.course ?? null, inMinutes: input.inMinutes ?? null },
  })
  await touched(ctx, order.id)
}

/** Fires held tickets whose time has come. Runs every minute, for all branches. */
export async function releaseDueTickets(ctx: Ctx): Promise<void> {
  const released = await ctx.tx
    .updateTable('ordering.ticket')
    .set({ state: 'new', firedAt: ctx.now.toISOString(), releaseAt: null })
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'held')
    .where('releaseAt', '<=', ctx.now.toISOString())
    .returning(['id', 'orderId'])
    .execute()
  for (const [orderId, tickets] of Map.groupBy(released, (t) => t.orderId)) {
    const order = await ctx.tx
      .selectFrom('ordering.guestOrder')
      .select('practice')
      .where('id', '=', orderId)
      .executeTakeFirstOrThrow()
    await announce(ctx, order, 'ordering.tickets_fired', { orderId, ticketIds: tickets.map((t) => t.id) })
    await ctx.live('ordering', { id: orderId })
  }
}

async function lockTicket(ctx: Ctx, ticketId: string) {
  await assertInCharge(ctx)
  const found = await ctx.tx
    .selectFrom('ordering.ticket')
    .select('orderId')
    .where('id', '=', ticketId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!found) throw notFound('Ticket')
  const order = await lockOrder(ctx, found.orderId)
  const ticket = await ctx.tx
    .selectFrom('ordering.ticket')
    .selectAll()
    .where('id', '=', ticketId)
    .executeTakeFirstOrThrow()
  return { order, ticket }
}

/** Announces the lines that are now ready in every place that makes part of them. */
async function announceReady(ctx: Ctx, order: OrderRow, lineIds: string[]): Promise<void> {
  if (lineIds.length === 0) return
  const waiting = await ctx.tx
    .selectFrom('ordering.ticketLine')
    .select('lineId')
    .where('lineId', 'in', lineIds)
    .where('cancelledAt', 'is', null)
    .where('readyAt', 'is', null)
    .execute()
  const ready = [...new Set(lineIds)].filter((id) => !waiting.some((w) => w.lineId === id))
  if (ready.length === 0) return
  await announce(ctx, order, 'ordering.lines_ready', {
    ...about(order, await tableIdsOf(ctx, order.id)),
    lineIds: ready,
  })
}

async function markLinesReady(ctx: Ctx, order: OrderRow, ticketId: string): Promise<void> {
  const marked = await ctx.tx
    .updateTable('ordering.ticketLine')
    .set({ readyAt: ctx.now.toISOString() })
    .where('ticketId', '=', ticketId)
    .where('readyAt', 'is', null)
    .where('cancelledAt', 'is', null)
    .returning('lineId')
    .execute()
  await announceReady(
    ctx,
    order,
    marked.map((m) => m.lineId),
  )
}

const allCancelled = async (ctx: Ctx, ticketId: string) =>
  !(await ctx.tx
    .selectFrom('ordering.ticketLine')
    .select('id')
    .where('ticketId', '=', ticketId)
    .where('cancelledAt', 'is', null)
    .executeTakeFirst())

/**
 * Moves a ticket one step on. The caller says which step it saw, so two people bumping at the same moment
 * move it once. Waiters may hand out what is ready; the rest is the kitchen's.
 */
export async function bumpTicket(ctx: Ctx, ticketId: string, from: KitchenState): Promise<void> {
  const { order, ticket } = await lockTicket(ctx, ticketId)
  if (from !== 'ready' || !ctx.can('ordering.take_orders')) ctx.require('ordering.run_kitchen')
  if (ticket.state !== from) return
  const to = (await allCancelled(ctx, ticketId)) ? 'served' : nextState(ticket.state)
  if (!to) throw conflict('ticket_held', 'This ticket has not been fired yet')
  const now = ctx.now.toISOString()
  await ctx.tx
    .updateTable('ordering.ticket')
    .set({
      state: to,
      ...(to === 'preparing' ? { startedBy: ctx.actor.name } : {}),
      ...(to === 'ready' ? { readyAt: now } : {}),
      ...(to === 'served' ? { servedAt: now } : {}),
    })
    .where('id', '=', ticketId)
    .execute()
  if (to === 'ready') await markLinesReady(ctx, order, ticketId)
  await (to === 'served' ? touched(ctx, order.id) : ctx.live('ordering', { id: order.id }))
}

export async function bumpLine(ctx: Ctx, ticketLineId: string, ready: boolean): Promise<void> {
  const found = await ctx.tx
    .selectFrom('ordering.ticketLine')
    .select(['ticketId', 'lineId'])
    .where('id', '=', ticketLineId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!found) throw notFound('Dish')
  const { order, ticket } = await lockTicket(ctx, found.ticketId)
  if (ticket.state === 'held') throw conflict('ticket_held', 'This ticket has not been fired yet')
  if (ticket.state === 'served') return
  const now = ctx.now.toISOString()
  await ctx.tx
    .updateTable('ordering.ticketLine')
    .set({ readyAt: ready ? now : null })
    .where('id', '=', ticketLineId)
    .where('cancelledAt', 'is', null)
    .execute()
  const waiting = await ctx.tx
    .selectFrom('ordering.ticketLine')
    .select('id')
    .where('ticketId', '=', ticket.id)
    .where('readyAt', 'is', null)
    .where('cancelledAt', 'is', null)
    .executeTakeFirst()
  const state = waiting ? 'preparing' : 'ready'
  await ctx.tx
    .updateTable('ordering.ticket')
    .set({ state, readyAt: waiting ? null : (ticket.readyAt ?? now) })
    .where('id', '=', ticket.id)
    .execute()
  if (ready) await announceReady(ctx, order, [found.lineId])
  await ctx.live('ordering', { id: order.id })
}

export async function recallTicket(ctx: Ctx, ticketId: string): Promise<void> {
  const { order, ticket } = await lockTicket(ctx, ticketId)
  if (ticket.state !== 'ready' && ticket.state !== 'served') return
  await ctx.tx
    .updateTable('ordering.ticket')
    .set({ state: 'preparing', recalled: true, readyAt: null, servedAt: null })
    .where('id', '=', ticketId)
    .execute()
  await ctx.tx
    .updateTable('ordering.ticketLine')
    .set({ readyAt: null })
    .where('ticketId', '=', ticketId)
    .execute()
  await ctx.audit('ordering.recalled', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number },
  })
  await ctx.live('ordering', { id: order.id })
}

/** Everything ready for one order was handed to the guest. */
export async function serveOrder(ctx: Ctx, order: OrderRow): Promise<void> {
  await ctx.tx
    .updateTable('ordering.ticket')
    .set({ state: 'served', servedAt: ctx.now.toISOString() })
    .where('orderId', '=', order.id)
    .where('state', '=', 'ready')
    .execute()
  await touched(ctx, order.id)
}

async function ticketViews(ctx: Ctx, ticketIds: string[]): Promise<Ticket[]> {
  if (ticketIds.length === 0) return []
  const tickets = await ctx.tx
    .selectFrom('ordering.ticket')
    .selectAll()
    .where('id', 'in', ticketIds)
    .execute()
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('id', 'in', [...new Set(tickets.map((t) => t.orderId))])
    .execute()
  const lines = await ctx.tx
    .selectFrom('ordering.ticketLine as t')
    .innerJoin('ordering.orderLine as l', 'l.id', 't.lineId')
    .select([
      't.id',
      't.ticketId',
      't.name',
      't.nameAr',
      't.setName',
      't.options',
      't.readyAt',
      't.cancelledAt',
      't.position',
      'l.qty',
      'l.soldBy',
      'l.seat',
      'l.note',
      'l.leaveOut',
      'l.allergyConflicts',
      'l.allergyConfirmedBy',
    ])
    .where('t.ticketId', 'in', ticketIds)
    .orderBy('t.position')
    .orderBy('t.cancelledAt', (o) => o.asc().nullsFirst())
    .execute()
  const stations = await listStations(ctx)
  const names = await tableNames(ctx)
  const { lateAfterMinutes } = await readSettings(ctx)
  const allergies = new Map<string, Ticket['allergies']>()
  for (const order of orders) {
    const guest = await guestOf(ctx, order)
    allergies.set(order.id, knownAllergies(order, guest?.allergies.map((a) => a.allergen) ?? []))
  }
  const tables = await ctx.tx
    .selectFrom('ordering.orderTable')
    .select(['orderId', 'tableId', 'releasedAt'])
    .where(
      'orderId',
      'in',
      orders.map((o) => o.id),
    )
    .execute()

  return ticketIds.flatMap((id) => {
    const ticket = tickets.find((t) => t.id === id)
    const order = orders.find((o) => o.id === ticket?.orderId)
    // A practice order that was put away leaves the screen with it.
    if (!ticket || !order || (order.practice && order.status === 'cancelled')) return []
    const station = stations.find((s) => s.id === ticket.stationId)
    return {
      id: ticket.id,
      orderId: order.id,
      orderNumber: order.number,
      channel: order.channel as Ticket['channel'],
      practice: order.practice,
      tableNames: names(
        tables
          .filter((t) => t.orderId === order.id && (!t.releasedAt || order.status !== 'open'))
          .map((t) => t.tableId),
      ),
      customerName: order.customerName,
      covers: order.covers,
      waiterName: order.waiterName,
      stationId: ticket.stationId,
      stationName: station?.name ?? null,
      stationNameAr: station?.nameAr ?? null,
      course: ticket.course,
      state: ticket.state,
      rush: ticket.rush,
      recalled: ticket.recalled,
      allergies: allergies.get(order.id) ?? [],
      note: order.note,
      firedAt: ticket.firedAt,
      releaseAt: ticket.releaseAt,
      readyAt: ticket.readyAt,
      dueBy: ticket.firedAt ? dueBy(ticket.firedAt, ticket.prepMinutes, lateAfterMinutes) : null,
      lines: lines
        .filter((l) => l.ticketId === id)
        .map(
          (l): TicketLine => ({
            id: l.id,
            name: l.name,
            nameAr: l.nameAr,
            qty: l.qty,
            soldBy: l.soldBy as TicketLine['soldBy'],
            options: l.options as TicketLine['options'],
            setName: l.setName,
            seat: l.seat,
            note: l.note,
            leaveOut: l.leaveOut,
            allergyConflicts: l.allergyConflicts as TicketLine['allergyConflicts'],
            allergyConfirmedBy: l.allergyConfirmedBy,
            ready: l.readyAt !== null,
            cancelled: l.cancelledAt !== null,
          }),
        ),
    }
  })
}

/** Tickets of one station, or of all of them for the person at the pass. */
export async function kitchenBoard(ctx: Ctx, stationId?: string): Promise<KitchenBoard> {
  const stations = await listStations(ctx)
  const first = stations[0]?.id
  const since = new Date(ctx.now.getTime() - 18 * 3_600_000).toISOString()
  const recent = new Date(ctx.now.getTime() - 30 * 60_000).toISOString()
  let query = ctx.tx
    .selectFrom('ordering.ticket')
    .select(['id', 'state'])
    .where('branchId', '=', ctx.branch)
    .where('sentAt', '>', since)
    .where((eb) => eb.or([eb('state', '<>', 'served'), eb('servedAt', '>', recent)]))
  if (stationId) {
    // Tickets sent before any station existed belong to the first one.
    query = query.where((eb) =>
      eb.or([eb('stationId', '=', stationId), ...(stationId === first ? [eb('stationId', 'is', null)] : [])]),
    )
  }
  const rows = await query.orderBy(sql`coalesce(fired_at, sent_at)`).orderBy('id').execute()
  const views = await ticketViews(
    ctx,
    rows.map((r) => r.id),
  )
  const open = views.filter((t) => t.state !== 'served' && t.state !== 'ready')
  const done = views
    .filter((t) => t.state === 'served' || t.state === 'ready')
    .sort((a, b) => (b.readyAt ?? '').localeCompare(a.readyAt ?? ''))
  const allDay = new Map<string, { name: string; nameAr: string | null; qty: number }>()
  for (const ticket of open) {
    // Practice food is not cooked, so it does not count towards what to make.
    if (ticket.state === 'held' || ticket.practice) continue
    for (const line of ticket.lines.filter((l) => !l.cancelled && !l.ready)) {
      const count = allDay.get(line.name) ?? { name: line.name, nameAr: line.nameAr, qty: 0 }
      count.qty += line.soldBy === 'weight' ? 1_000 : line.qty
      allDay.set(line.name, count)
    }
  }
  const stationAt = (id: string | null) => stations.findIndex((s) => s.id === id)
  const waitingSince = (t: Ticket) => t.firedAt ?? t.releaseAt ?? ''
  return {
    stations,
    // Rushed tickets first, then oldest first. What is still held comes last.
    tickets: open.toSorted(
      (a, b) =>
        Number(a.state === 'held') - Number(b.state === 'held') ||
        Number(b.rush) - Number(a.rush) ||
        waitingSince(a).localeCompare(waitingSince(b)) ||
        a.orderNumber - b.orderNumber ||
        a.course - b.course ||
        stationAt(a.stationId) - stationAt(b.stationId),
    ),
    done: done.slice(0, 20),
    allDay: [...allDay.values()].sort((a, b) => b.qty - a.qty),
  }
}

/** Order numbers for the screen guests watch: orders that are not at a table. */
export async function pickupBoard(ctx: Ctx): Promise<{ preparing: number[]; ready: number[] }> {
  const branch = await getBranch(ctx, ctx.branch)
  const rows = await ctx.tx
    .selectFrom('ordering.ticket as t')
    .innerJoin('ordering.guestOrder as o', 'o.id', 't.orderId')
    .select(['o.number', 't.state', 't.readyAt'])
    .where('o.branchId', '=', ctx.branch)
    .where('o.businessDay', '=', businessDay(ctx.now, branch.closingHour))
    .where('o.status', '<>', 'cancelled')
    .where('o.practice', '=', false)
    .where('t.state', 'in', ['new', 'preparing', 'ready'])
    .where((eb) =>
      eb.not(
        eb.exists(
          eb.selectFrom('ordering.orderTable as x').select('x.id').whereRef('x.orderId', '=', 'o.id'),
        ),
      ),
    )
    .orderBy('o.number')
    .execute()
  const numbers = [...new Set(rows.map((r) => r.number))]
  const cooking = new Set(rows.filter((r) => r.state !== 'ready').map((r) => r.number))
  return {
    preparing: numbers.filter((n) => cooking.has(n)),
    ready: numbers.filter((n) => !cooking.has(n)),
  }
}

/** A dish on a ticket with what printing needs beyond the kitchen screen: which line it is and who makes it. */
export interface PrintedLine extends TicketLine {
  lineId: string
  area: PrepArea
  cancelledAt: string | null
}
export type PrintedTicket = Omit<Ticket, 'lines'> & { lines: PrintedLine[] }

/** Tickets as the printers need them. */
export async function ticketsForPrint(ctx: Ctx, ticketIds: readonly string[]): Promise<PrintedTicket[]> {
  const views = await ticketViews(ctx, [...ticketIds])
  if (views.length === 0) return []
  const rows = await ctx.tx
    .selectFrom('ordering.ticketLine as t')
    .innerJoin('ordering.orderLine as l', 'l.id', 't.lineId')
    .select(['t.id', 't.lineId', 't.name', 't.cancelledAt', 'l.prepArea', 'l.parts'])
    .where('t.ticketId', 'in', [...ticketIds])
    .execute()
  const byId = new Map(
    rows.map((r) => {
      const part = partsOf(r as unknown as LineRow).find((p) => p.name === r.name)
      const area = (part?.prepArea ?? r.prepArea) as PrepArea
      return [r.id, { lineId: r.lineId, area, cancelledAt: r.cancelledAt }]
    }),
  )
  return views.map((view) => ({
    ...view,
    lines: view.lines.map((line) => ({
      ...line,
      ...(byId.get(line.id) as Pick<PrintedLine, 'lineId' | 'area' | 'cancelledAt'>),
    })),
  }))
}

/** The tickets that carry any of these lines. */
export async function ticketIdsOfLines(ctx: Ctx, lineIds: readonly string[]): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('ordering.ticketLine')
    .select('ticketId')
    .where('lineId', 'in', [...lineIds])
    .execute()
  return [...new Set(rows.map((r) => r.ticketId))].sort()
}
