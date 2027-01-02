import type {
  Allergen,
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
import { recipeMarks } from '../../../platform/recipe-marks.ts'
import { childrenDishes, itemIndex, marksOfItems } from '../../catalog/index.ts'
import { getBranch, listBrands } from '../../identity/index.ts'
import { readyBy } from '../domain/iftar.ts'
import { dueBy, isDrink, nextState, startDelays, stationFor } from '../domain/kitchen.ts'
import { ofThisDish } from '../domain/set-allergens.ts'
import { bringAllergensUpToDate, setDishAllergens } from './allergens.ts'
import { ageAsked, assertIdChecked } from './id-check.ts'
import { readIftar, retimeIftar } from './iftar.ts'
import { assertPacked, stillToPack } from './packing.ts'
import { announce } from './practice.ts'
import { checkServing } from './serving.ts'
import { readSettings } from './settings.ts'
import { about, allergiesOf, tableIdsOf, tableNames, touched } from './shared.ts'
import { assertInCharge, type LineRow, lockOrder, type OrderRow, optionsOf, partsOf } from './state.ts'

export async function listStations(ctx: Ctx): Promise<Station[]> {
  const rows = await ctx.tx
    .selectFrom('ordering.station')
    .select(['id', 'name', 'nameAr', 'areas', 'printer', 'backupPrinter', 'takesPork'])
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

const plainOptions = (list: { name: string; nameAr: string | null; qty: number; onSide?: boolean }[]) =>
  list.map(({ name, nameAr, qty, onSide }) => ({ name, nameAr, qty, ...(onSide ? { onSide } : {}) }))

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
        menuItemId: line.menuItemId,
        optionIds: optionsOf(line).flatMap((o) => o.optionId ?? []),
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
    menuItemId: p.menuItemId,
    optionIds: [...optionsOf(line), ...p.options].flatMap((o) => o.optionId ?? []),
  }))
}

/** The dishes that go to the pork station. Looked up only where a branch has one. */
async function porkDishes<T extends { menuItemId: string | null; optionIds: string[] }>(
  ctx: Ctx,
  stations: readonly Station[],
  dishes: readonly T[],
): Promise<Set<T>> {
  if (!stations.some((s) => s.takesPork)) return new Set()
  const marks = await marksOfItems(ctx, [...new Set(dishes.flatMap((d) => d.menuItemId ?? []))])
  const extras = (await recipeMarks(ctx)).options
  return new Set(
    dishes.filter(
      (d) => marks.get(d.menuItemId ?? '')?.pork || d.optionIds.some((id) => extras.get(id)?.pork),
    ),
  )
}

/**
 * A dish that came back is cooked a second time: new tickets where it was made, first in line, marked "again". The
 * guest is charged nothing, so the line itself is left as it is.
 */
export async function remake(ctx: Ctx, order: OrderRow, line: LineRow, qty: number): Promise<void> {
  await bringAllergensUpToDate(ctx, [line])
  const made = await ctx.tx
    .selectFrom('ordering.ticketLine as l')
    .innerJoin('ordering.ticket as t', 't.id', 'l.ticketId')
    .selectAll('l')
    .select(['t.stationId', 't.course', 't.prepMinutes'])
    .where('l.lineId', '=', line.id)
    .where('l.cancelledAt', 'is', null)
    .where('t.again', '=', false)
    .orderBy('l.position')
    .execute()
  const now = ctx.now.toISOString()
  const fired: string[] = []
  for (const group of Map.groupBy(made, (d) => d.stationId).values()) {
    const first = group[0]
    if (!first) continue
    const ticketId = ctx.newId()
    await ctx.tx
      .insertInto('ordering.ticket')
      .values({
        id: ticketId,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId: order.id,
        stationId: first.stationId,
        course: first.course,
        state: 'new',
        rush: true,
        again: true,
        prepMinutes: first.prepMinutes,
        sentAt: now,
        firedAt: now,
      })
      .execute()
    await ctx.tx
      .insertInto('ordering.ticketLine')
      .values(
        group.map((d, position) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: ctx.branch,
          ticketId,
          lineId: line.id,
          position,
          name: d.name,
          nameAr: d.nameAr,
          setName: d.setName,
          options: json(d.options),
          // Only as many as came back, which may be fewer than the line.
          againQty: qty < line.qty ? qty : null,
        })),
      )
      .execute()
    fired.push(ticketId)
  }
  if (fired.length === 0) return
  await announce(ctx, order, 'ordering.tickets_fired', { orderId: order.id, ticketIds: fired })
}

/**
 * Sends unsent lines to their stations, one ticket per station and course. Held courses wait to be fired;
 * a pre-order waits until it is time to cook it.
 */
export async function sendLines(
  ctx: Ctx,
  order: OrderRow,
  lines: readonly LineRow[],
  options: {
    holdCourses?: readonly number[]
    rush?: boolean
    /** Staff sending, as opposed to food already paid for: the ID question must have been answered. */
    askId?: boolean
    /** Already paid, so an order that waits for its payment may go in. */
    paid?: boolean
  } = {},
): Promise<void> {
  if (lines.length === 0) return
  // The one way into the kitchen, so an order that waits for payment cannot slip in by another door.
  if (order.payBy && !options.paid) {
    throw conflict('waiting_for_payment', 'This order goes to the kitchen once it is paid')
  }
  await checkServing(ctx, order, order.channel, lines)
  // After the law's own "no": nobody is asked for an ID for what may not be sold anyway.
  if (options.askId) assertIdChecked(ctx, order, lines)
  const stations = await listStations(ctx)
  const { releaseLeadMinutes, childrenFirst, childrenHeadStartMinutes } = await readSettings(ctx)
  // At Maghrib the food has to be ready a little sooner, so that it is on the table when the fast is broken.
  const readyAt =
    order.dueAt && order.atMaghrib
      ? readyBy(new Date(order.dueAt), (await readIftar(ctx)).runMinutes).getTime()
      : order.dueAt && Date.parse(order.dueAt)
  const releaseAt = readyAt ? new Date(readyAt - releaseLeadMinutes * 60_000).toISOString() : null
  const later = releaseAt && releaseAt > ctx.now.toISOString() ? releaseAt : null
  // Also for what was paid before it is cooked, which nobody is asked about: the ticket still says it.
  const current = await bringAllergensUpToDate(ctx, lines)
  const dishes = current.flatMap(dishesOf).filter((d) => d.area !== 'none')
  // Alcohol and shisha ordered ahead and paid wait on tickets of their own until the ID has been seen.
  const waitsForId = (line: LineRow) => aheadPaid(order) && !order.idCheckedAge && ageAsked(line) !== null
  const porky = await porkDishes(ctx, stations, dishes)
  const stationOf = (d: (typeof dishes)[number]) => stationFor(d.area, stations, porky.has(d))
  const tables = await tableIdsOf(ctx, order.id)
  const children = childrenFirst
    ? await childrenDishes(
        ctx,
        dishes.flatMap((d) => [d.menuItemId, d.line.menuItemId].flatMap((id) => id ?? [])),
      )
    : new Set<string>()
  // A child's own dish, or a dish of a set menu made for children.
  const forChild = (d: (typeof dishes)[number]) =>
    children.has(d.menuItemId ?? '') || children.has(d.line.menuItemId ?? '')
  // Only at a table do the grown-ups wait: a takeaway leaves in one bag.
  const childrenGoNow =
    tables.length > 0 &&
    childrenHeadStartMinutes > 0 &&
    !later &&
    dishes.some((d) => forChild(d) && !(options.holdCourses ?? []).includes(d.line.course))
  const groups = Map.groupBy(dishes, (d) =>
    [
      stationOf(d) ?? '',
      d.line.course,
      waitsForId(d.line),
      forChild(d),
      // While food waits for the children, drinks go on a ticket of their own.
      childrenGoNow && isDrink(d.area),
    ].join(':'),
  )
  const afterChildren = new Date(ctx.now.getTime() + childrenHeadStartMinutes * 60_000).toISOString()
  const now = ctx.now.toISOString()
  const fired: string[] = []
  for (const group of groups.values()) {
    const first = group[0]
    if (!first) continue
    const forId = waitsForId(first.line)
    const onHold = (options.holdCourses ?? []).includes(first.line.course)
    const childs = forChild(first)
    // Their food follows the children's by a few minutes. Drinks never wait.
    const follows = childrenGoNow && !childs && !onHold && !group.every((d) => isDrink(d.area))
    const held = forId || later !== null || onHold || follows
    const ticketId = ctx.newId()
    const prep = group.flatMap((d) => d.prepMinutes ?? [])
    await ctx.tx
      .insertInto('ordering.ticket')
      .values({
        id: ticketId,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId: order.id,
        stationId: stationOf(first),
        course: first.line.course,
        state: held ? 'held' : 'new',
        rush: (options.rush ?? false) || childs,
        forChildren: childs,
        prepMinutes: prep.length ? Math.max(...prep) : null,
        sentAt: now,
        // A dish that takes longer than the usual notice is started that much earlier.
        // No time releases what waits for an ID: a person does.
        releaseAt: forId
          ? null
          : later
            ? earlier(later, prep.length ? Math.max(...prep) - releaseLeadMinutes : 0)
            : follows
              ? afterChildren
              : null,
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

/** An order placed ahead of a booking: at a table later, paid before it is made. */
const aheadPaid = (order: Pick<OrderRow, 'channel' | 'dueAt'>) =>
  order.channel === 'table_qr' && order.dueAt !== null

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
  await refreshTickets(
    ctx,
    fired.map((t) => t.id),
  )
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

/** The guests are in a hurry: what the kitchen has and has not finished goes to the front of its screen. */
export async function rushOrder(ctx: Ctx, order: OrderRow): Promise<void> {
  const rushed = await ctx.tx
    .updateTable('ordering.ticket')
    .set({ rush: true })
    .where('orderId', '=', order.id)
    .where('state', 'in', ['held', 'new', 'preparing'])
    .returning('id')
    .execute()
  if (rushed.length === 0) throw conflict('nothing_to_rush', 'The kitchen has nothing left to hurry')
  await ctx.audit('ordering.rushed', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number },
  })
  await touched(ctx, order.id)
}

/**
 * Tells the kitchen's printers that an order's allergies changed. Screens show them by themselves; paper that is
 * already out does not.
 */
export async function warnKitchen(ctx: Ctx, orderId: string): Promise<void> {
  const order = await lockOrder(ctx, orderId)
  const fired = await ctx.tx
    .selectFrom('ordering.ticket')
    .select('id')
    .where('orderId', '=', orderId)
    .where('state', 'in', ['new', 'preparing', 'ready'])
    .execute()
  if (fired.length === 0) return
  await announce(ctx, order, 'ordering.allergy_told', { orderId, ticketIds: fired.map((t) => t.id) })
}

const earlier = (at: string, minutes: number) =>
  minutes > 0 ? new Date(Date.parse(at) - minutes * 60_000).toISOString() : at

/** Fires held tickets whose time has come. Runs every minute, for all branches. */
export async function releaseDueTickets(ctx: Ctx): Promise<void> {
  await retimeIftar(ctx)
  const released = await ctx.tx
    .updateTable('ordering.ticket')
    .set({ state: 'new', firedAt: ctx.now.toISOString(), releaseAt: null })
    .where('branchId', '=', ctx.branch)
    .where('state', '=', 'held')
    .where('releaseAt', '<=', ctx.now.toISOString())
    .returning(['id', 'orderId'])
    .execute()
  await refreshTickets(
    ctx,
    released.map((t) => t.id),
  )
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

/** A held course may have waited an hour: the menu is asked again as it starts. */
async function refreshTickets(ctx: Ctx, ticketIds: readonly string[]): Promise<void> {
  if (ticketIds.length === 0) return
  const lines = await ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('id', 'in', (eb) =>
      eb.selectFrom('ordering.ticketLine').select('lineId').where('ticketId', 'in', ticketIds),
    )
    .execute()
  await bringAllergensUpToDate(ctx, lines)
}

const actorId = (ctx: Ctx) => (ctx.actor.kind === 'user' ? ctx.actor.id : null)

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

/** What a ticket must warn of: the table's allergies, and those of anybody whose dish on it was confirmed. */
function warningsOf(
  known: readonly Allergen[],
  lines: readonly { allergyConflicts: string[]; cancelledAt: string | null }[],
): Allergen[] {
  const live = lines.filter((l) => !l.cancelledAt).flatMap((l) => l.allergyConflicts as Allergen[])
  return [...new Set([...known, ...live])]
}

async function unseenAllergies(
  ctx: Ctx,
  order: OrderRow,
  ticket: { id: string; allergySeen: string[] },
): Promise<Allergen[]> {
  const lines = await ctx.tx
    .selectFrom('ordering.ticketLine as t')
    .innerJoin('ordering.orderLine as l', 'l.id', 't.lineId')
    .select(['l.allergyConflicts', 't.cancelledAt'])
    .where('t.ticketId', '=', ticket.id)
    .execute()
  return warningsOf(await allergiesOf(ctx, order), lines).filter((a) => !ticket.allergySeen.includes(a))
}

/**
 * Moves a ticket one step on. The caller says which step it saw, so two people bumping at the same moment
 * move it once. Waiters may hand out what is ready; the rest is the kitchen's.
 */
export async function bumpTicket(
  ctx: Ctx,
  ticketId: string,
  from: KitchenState,
  sawAllergies?: readonly Allergen[],
): Promise<void> {
  const { order, ticket } = await lockTicket(ctx, ticketId)
  if (from !== 'ready' || !ctx.can('ordering.take_orders')) ctx.require('ordering.run_kitchen')
  if (ticket.state !== from) return
  // A ticket whose dishes were all cancelled has nothing left to warn about.
  const cancelled = await allCancelled(ctx, ticketId)
  const unseen = cancelled ? [] : await unseenAllergies(ctx, order, ticket)
  if (unseen.length > 0) {
    ctx.require('ordering.run_kitchen')
    if (!unseen.every((a) => sawAllergies?.includes(a))) {
      throw conflict('allergy_unseen', 'Say first that you saw the allergy')
    }
    await ctx.tx
      .updateTable('ordering.ticket')
      .set({ allergySeen: [...ticket.allergySeen, ...unseen], allergySeenBy: ctx.actor.name })
      .where('id', '=', ticketId)
      .execute()
    await ctx.audit('ordering.allergy_seen', {
      entity: 'order',
      entityId: order.id,
      details: { number: order.number, allergens: unseen, by: ctx.actor.name },
    })
    // On food that is cooking or ready it says only that: a warning is not a "ready" or a "served".
    if (ticket.state !== 'new') return ctx.live('ordering', { id: order.id })
  }
  const to = cancelled ? 'served' : nextState(ticket.state)
  if (!to) throw conflict('ticket_held', 'This ticket has not been fired yet')
  if (to === 'served' && !cancelled) await assertPacked(ctx, order)
  const now = ctx.now.toISOString()
  await ctx.tx
    .updateTable('ordering.ticket')
    .set({
      state: to,
      ...(to === 'preparing'
        ? { startedBy: ctx.actor.name, startedById: actorId(ctx), startedAt: ticket.startedAt ?? now }
        : {}),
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
  if (ready && (await unseenAllergies(ctx, order, ticket)).length > 0) {
    throw conflict('allergy_unseen', 'Say first that you saw the allergy')
  }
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
    .set({
      state,
      readyAt: waiting ? null : (ticket.readyAt ?? now),
      startedAt: ticket.startedAt ?? now,
      // A dish ticked off without starting the ticket: whoever ticked it cooked it.
      ...(ticket.startedAt ? {} : { startedBy: ctx.actor.name, startedById: actorId(ctx) }),
    })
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
  await assertPacked(ctx, order)
  const ready = await ctx.tx
    .selectFrom('ordering.ticket')
    .selectAll()
    .where('orderId', '=', order.id)
    .where('state', '=', 'ready')
    .execute()
  for (const ticket of ready) {
    if (await allCancelled(ctx, ticket.id)) continue
    if ((await unseenAllergies(ctx, order, ticket)).length > 0) {
      throw conflict('allergy_unseen', 'The kitchen has not seen the allergy yet')
    }
  }
  await ctx.tx
    .updateTable('ordering.ticket')
    .set({ state: 'served', servedAt: ctx.now.toISOString() })
    .where('orderId', '=', order.id)
    .where('state', '=', 'ready')
    .execute()
  await touched(ctx, order.id)
}

/** Names the brand of a ticket's dishes. With one brand there is nothing to tell apart. */
async function brandNames(ctx: Ctx): Promise<(itemIds: string[]) => string | null> {
  const brands = await listBrands(ctx)
  if (brands.length < 2) return () => null
  const names = new Map(brands.map((b) => [b.id, b.name]))
  const brandOf = new Map((await itemIndex(ctx)).map((i) => [i.id, i.brandId]))
  return (itemIds) =>
    [...new Set(itemIds.map((id) => names.get(brandOf.get(id) ?? '')).filter(Boolean))].join(' · ') || null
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
      't.lineId',
      't.name',
      't.nameAr',
      't.setName',
      't.options',
      't.readyAt',
      't.cancelledAt',
      't.position',
      't.againQty',
      'l.menuItemId',
      'l.qty',
      'l.soldBy',
      'l.seat',
      'l.note',
      'l.leaveOut',
      'l.allergens',
      'l.allergyConflicts',
      'l.allergyConfirmedBy',
      'l.prepMinutes',
      'l.parts',
      'l.containsAlcohol',
      'l.options as orderedOptions',
    ])
    .where('t.ticketId', 'in', ticketIds)
    .orderBy('t.position')
    .orderBy('t.cancelledAt', (o) => o.asc().nullsFirst())
    .execute()
  const inSets = await setDishAllergens(
    ctx,
    lines.filter((l) => l.setName).map((l) => ({ ...l, id: l.lineId }) as unknown as LineRow),
  )
  const stations = await listStations(ctx)
  const brandOf = await brandNames(ctx)
  const names = await tableNames(ctx)
  const settings = await readSettings(ctx)
  const { lateAfterMinutes, cookTogether } = settings
  // Food for Maghrib is late once it is not ready in time to be carried out.
  const runMinutes = orders.some((o) => o.atMaghrib) ? (await readIftar(ctx)).runMinutes : 0
  const unpacked = new Set<string>()
  for (const order of settings.packCheck ? orders : []) {
    if (await stillToPack(ctx, order, settings)) unpacked.add(order.id)
  }
  const allergies = new Map<string, Ticket['allergies']>()
  for (const order of orders) {
    allergies.set(order.id, await allergiesOf(ctx, order))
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

  // Pork and alcohol are said on the ticket, whether the item says so or a recipe does.
  const dishIds = (l: (typeof lines)[number]) => [
    ...(l.menuItemId ? [l.menuItemId] : []),
    ...partsOf(l).flatMap((p) => p.menuItemId ?? []),
  ]
  const marks = await marksOfItems(ctx, [...new Set(lines.flatMap(dishIds))])
  const extras = (await recipeMarks(ctx)).options
  const holdsOf = (l: (typeof lines)[number]): TicketLine['holds'] => {
    const dishes = dishIds(l).flatMap((id) => marks.get(id) ?? [])
    const added = optionsOf({ options: l.orderedOptions }).flatMap((o) => extras.get(o.optionId ?? '') ?? [])
    const pork = [...dishes, ...added].some((d) => d.pork)
    const alcohol = l.containsAlcohol || [...dishes, ...added].some((d) => d.alcohol)
    return [...(pork ? (['pork'] as const) : []), ...(alcohol ? (['alcohol'] as const) : [])]
  }

  // Looked up by id: searched through for every ticket, the work grew with the square of the tickets on the screen.
  const ticketById = new Map(tickets.map((t) => [t.id, t]))
  const orderById = new Map(orders.map((o) => [o.id, o]))
  const tablesOf = Map.groupBy(tables, (t) => t.orderId)
  const linesOf = Map.groupBy(lines, (l) => l.ticketId)
  return ticketIds.flatMap((id) => {
    const ticket = ticketById.get(id)
    const order = ticket && orderById.get(ticket.orderId)
    // A practice order that was put away leaves the screen with it.
    if (!ticket || !order || (order.practice && order.status === 'cancelled')) return []
    const station = stations.find((s) => s.id === ticket.stationId)
    const known = allergies.get(order.id) ?? []
    const own = linesOf.get(id) ?? []
    const warnings = warningsOf(known, own)
    const unseen = own.every((l) => l.cancelledAt) ? [] : warnings
    // A dish of a set menu has its own cooking time.
    const delays = cookTogether
      ? startDelays(
          own.map((l) => {
            if (l.cancelledAt) return null
            const part = l.setName
              ? partsOf(l as unknown as LineRow).find((p) => p.name === l.name)
              : undefined
            return (part ? part.prepMinutes : l.prepMinutes) ?? null
          }),
        )
      : []
    return {
      id: ticket.id,
      orderId: order.id,
      orderNumber: order.number,
      channel: order.channel as Ticket['channel'],
      practice: order.practice,
      brand: brandOf(own.map((l) => l.menuItemId)),
      tableNames: names(
        (tablesOf.get(order.id) ?? [])
          .filter((t) => !t.releasedAt || order.status !== 'open')
          .map((t) => t.tableId),
      ),
      handover: order.handover as Ticket['handover'],
      car: order.car,
      customerName: order.customerName,
      covers: order.covers,
      waiterName: order.waiterName,
      stationId: ticket.stationId,
      stationName: station?.name ?? null,
      stationNameAr: station?.nameAr ?? null,
      course: ticket.course,
      state: ticket.state,
      dueAt: order.dueAt,
      atMaghrib: order.atMaghrib,
      forChildren: ticket.forChildren,
      rush: ticket.rush,
      again: ticket.again,
      recalled: ticket.recalled,
      allergies: warnings,
      unseenAllergies: ticket.state === 'served' ? [] : unseen.filter((a) => !ticket.allergySeen.includes(a)),
      allergySeenBy: ticket.allergySeenBy,
      note: order.note,
      firedAt: ticket.firedAt,
      releaseAt: ticket.releaseAt,
      readyAt: ticket.readyAt,
      startedAt: ticket.startedAt,
      toPack: unpacked.has(order.id),
      dueBy: !ticket.firedAt
        ? null
        : order.atMaghrib && order.dueAt
          ? readyBy(new Date(order.dueAt), runMinutes).toISOString()
          : dueBy(ticket.firedAt, ticket.prepMinutes, lateAfterMinutes),
      lines: own.map(
        (l, index): TicketLine => ({
          id: l.id,
          lineId: l.lineId,
          name: l.name,
          nameAr: l.nameAr,
          qty: l.againQty ?? l.qty,
          soldBy: l.soldBy as TicketLine['soldBy'],
          options: l.options as TicketLine['options'],
          setName: l.setName,
          seat: l.seat,
          note: l.note,
          leaveOut: l.leaveOut,
          // What was confirmed, and what an allergy told since makes of this dish.
          allergyConflicts: warnedOn(l, known, inSets.get(l.lineId)),
          allergyConfirmedBy: l.allergyConfirmedBy,
          holds: holdsOf(l),
          ready: l.readyAt !== null,
          cancelled: l.cancelledAt !== null,
          startAfterMinutes: delays[index] ?? null,
        }),
      ),
    }
  })
}

/** How many finished tickets the screen offers to bring back. */
const RECALLABLE = 20

/** Tickets of one station, or of all of them for the person at the pass. */
export async function kitchenBoard(ctx: Ctx, stationId?: string): Promise<KitchenBoard> {
  const stations = await listStations(ctx)
  const first = stations[0]?.id
  const since = new Date(ctx.now.getTime() - 18 * 3_600_000).toISOString()
  const ahead = new Date(ctx.now.getTime() + 18 * 3_600_000).toISOString()
  const recent = new Date(ctx.now.getTime() - 30 * 60_000).toISOString()
  let query = ctx.tx
    .selectFrom('ordering.ticket')
    .select('id')
    .where('branchId', '=', ctx.branch)
    // Age counts from when the kitchen got it, so a pre-order sent days ago is there when it is cooked.
    // One that waits shows up on its day.
    .where((eb) =>
      eb.or([
        eb.and([eb('state', '<>', 'held'), eb(eb.fn.coalesce('firedAt', 'sentAt'), '>', since)]),
        eb.and([
          eb('state', '=', 'held'),
          eb.or([
            eb('releaseAt', '<', ahead),
            eb.and([eb('releaseAt', 'is', null), eb('sentAt', '>', since)]),
          ]),
        ]),
      ]),
    )
  if (stationId) {
    // Tickets sent before any station existed belong to the first one.
    query = query.where((eb) =>
      eb.or([eb('stationId', '=', stationId), ...(stationId === first ? [eb('stationId', 'is', null)] : [])]),
    )
  }
  const oldestFirst = [sql`coalesce(fired_at, sent_at)`, sql`id`] as const
  const unserved = await query
    .where('state', '<>', 'served')
    .orderBy(oldestFirst[0])
    .orderBy(oldestFirst[1])
    .execute()
  // Of what was served only the newest are shown, so only they are read: at a busy hour hundreds were served in the
  // last half hour, and every kitchen screen built all of them at every change.
  const served = await query
    .where('state', '=', 'served')
    .where('servedAt', '>', recent)
    .orderBy('readyAt', (o) => o.desc().nullsLast())
    .orderBy(oldestFirst[0])
    .orderBy(oldestFirst[1])
    .limit(RECALLABLE)
    .execute()
  const views = await ticketViews(
    ctx,
    [...unserved, ...served].map((r) => r.id),
  )
  // Ready food with an allergy the kitchen has not seen comes back in front of them.
  const waitsForKitchen = (t: Ticket) =>
    t.state !== 'served' && (t.state !== 'ready' || t.unseenAllergies.length > 0)
  const open = views.filter(waitsForKitchen)
  const done = views
    .filter((t) => !waitsForKitchen(t))
    .sort((a, b) => (b.readyAt ?? '').localeCompare(a.readyAt ?? ''))
  const allDay = new Map<string, { name: string; nameAr: string | null; qty: number }>()
  for (const ticket of open) {
    // Practice food is not cooked, and ready food is made, so neither counts towards what to make.
    if (ticket.state === 'held' || ticket.state === 'ready' || ticket.practice) continue
    for (const line of ticket.lines.filter((l) => !l.cancelled && !l.ready)) {
      const count = allDay.get(line.name) ?? { name: line.name, nameAr: line.nameAr, qty: 0 }
      count.qty += line.soldBy === 'weight' ? 1_000 : line.qty
      allDay.set(line.name, count)
    }
  }
  const stationAt = (id: string | null) => stations.findIndex((s) => s.id === id)
  const waitingSince = (t: Ticket) => t.firedAt ?? t.releaseAt ?? ''
  return {
    recipeCards: (await readSettings(ctx)).recipeCards,
    stations,
    // Rushed tickets first, then oldest first. What is still held comes last.
    tickets: open.toSorted(
      (a, b) =>
        Number(a.state === 'held') - Number(b.state === 'held') ||
        // What is cooked a second time has a guest who has waited once already.
        Number(b.again) - Number(a.again) ||
        Number(b.rush) - Number(a.rush) ||
        waitingSince(a).localeCompare(waitingSince(b)) ||
        a.orderNumber - b.orderNumber ||
        a.course - b.course ||
        stationAt(a.stationId) - stationAt(b.stationId),
    ),
    toHandOut: done.filter((t) => t.state === 'ready').reverse(),
    done: done.slice(0, RECALLABLE),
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
    // Today's orders, and pre-orders taken earlier that are being cooked now.
    .where((eb) =>
      eb.or([
        eb('o.businessDay', '=', businessDay(ctx.now, branch.closingHour)),
        eb.and([
          eb('o.dueAt', 'is not', null),
          eb('t.firedAt', '>', new Date(ctx.now.getTime() - 12 * 3_600_000).toISOString()),
        ]),
      ]),
    )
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

/** The allergies this dish on a ticket warns of. */
function warnedOn(
  line: { name: string; setName: string | null; allergyConflicts: string[]; allergens: string[] },
  known: readonly Allergen[],
  dishes: readonly { name: string; own: Allergen[]; others: Allergen[] }[] | undefined,
): Allergen[] {
  const warned = [
    ...new Set([...line.allergyConflicts, ...line.allergens.filter((a) => known.includes(a as Allergen))]),
  ] as Allergen[]
  const dish = line.setName ? dishes?.find((d) => d.name === line.name) : undefined
  return dish ? ofThisDish(warned, dish.own, dish.others) : warned
}
