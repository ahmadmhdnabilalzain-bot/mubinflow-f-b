import type {
  Allergen,
  Channel,
  Handover,
  OpenOrderInput,
  OrderChanges,
  OrderSummary,
} from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { recordUses } from '../../catalog/index.ts'
import { listTables } from '../../floor/index.ts'
import { guestForOrder } from '../../guests/index.ts'
import { assertSelling, getBranch, listNames } from '../../identity/index.ts'
import { answerDeposits, assertDepositAnswered, billsInDoubt } from '../../payments/index.ts'
import { feeProfile } from '../../tax/index.ts'
import { dueBy } from '../domain/kitchen.ts'
import { overdue } from '../domain/waiting.ts'
import { warnKitchen } from './kitchen.ts'
import { confirmAllergies, giveBack, voidSent } from './lines.ts'
import { announce, discardPractice, trainingFor } from './practice.ts'
import { checkArea } from './serving.ts'
import { readSettings } from './settings.ts'
import { about, allergiesOf, markChanged, tableIdsOf, tableNames, touched, unseenNews } from './shared.ts'
import {
  assertInCharge,
  assertNotAwaitingPayment,
  assertUnpaid,
  billable,
  ensureRestCheck,
  hasPayments,
  type LineRow,
  loadState,
  loadStates,
  lockOpenOrder,
  type OrderRow,
  resetSplit,
  sumTotals,
} from './state.ts'
import { unsentOf } from './unsent.ts'
import { screenInUse } from './waiting.ts'
import { assertWaitingCovered } from './waiting-money.ts'

async function checkTables(ctx: Ctx, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return
  const known = new Set((await listTables(ctx)).map((t) => t.id))
  if (ids.some((id) => !known.has(id))) throw invalid('unknown_table', 'This table is not in this branch')
}

/** Holds the tables until the transaction ends, always in the same order so two phones cannot block each other. */
async function lockTables(ctx: Ctx, ids: readonly string[]): Promise<void> {
  for (const id of [...ids].sort()) await ctx.lock(`ordering.table:${id}`)
}

const openOn = (ctx: Ctx, tableIds: readonly string[]) =>
  ctx.tx
    .selectFrom('ordering.orderTable as t')
    .innerJoin('ordering.guestOrder as o', 'o.id', 't.orderId')
    .selectAll('o')
    .select('t.tableId')
    .where('t.tableId', 'in', [...tableIds])
    .where('t.releasedAt', 'is', null)
    .execute()

async function seat(ctx: Ctx, orderId: string, tableIds: readonly string[]): Promise<void> {
  if (tableIds.length === 0) return
  // Somebody sits there again, so it was cleared.
  await markCleared(ctx, tableIds)
  await ctx.tx
    .insertInto('ordering.orderTable')
    .values(
      tableIds.map((tableId) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId,
        tableId,
      })),
    )
    .execute()
}

const TAKEN_AWAY: readonly Channel[] = ['takeaway', 'phone', 'web', 'counter']

export async function release(ctx: Ctx, orderId: string, tableIds?: readonly string[]): Promise<void> {
  let query = ctx.tx
    .updateTable('ordering.orderTable')
    .set({ releasedAt: ctx.now.toISOString() })
    .where('orderId', '=', orderId)
    .where('releasedAt', 'is', null)
  if (tableIds) query = query.where('tableId', 'in', [...tableIds])
  await query.execute()
}

export interface NewOrder {
  channel: Channel
  tableIds?: readonly string[]
  covers?: number | null | undefined
  customerName?: string | null | undefined
  phone?: string | null | undefined
  address?: string | null | undefined
  dueAt?: string | null | undefined
  handover?: Handover | undefined
  car?: string | null | undefined
  note?: string | null | undefined
  guestId?: string | null | undefined
  reservationId?: string | null | undefined
}

/**
 * Opens an order, or returns the one already open on the table: two waiters tapping the same table at the same
 * moment get one order.
 */
export async function openOrder(
  ctx: Ctx,
  input: NewOrder,
  /**
   * continuing: for items that are already being served and move to another table. Never refused.
   * trainingId: the shift of somebody who was practising when they asked, when this runs later without them.
   */
  options: { continuing?: boolean; trainingId?: string | null | undefined } = {},
): Promise<{ order: OrderRow; opened: boolean }> {
  await assertInCharge(ctx)
  const tableIds = [...new Set(input.tableIds ?? [])]
  await checkTables(ctx, tableIds)
  await lockTables(ctx, tableIds)
  const trainingId = options.trainingId ?? (await trainingFor(ctx, input.channel))
  const practice = trainingId !== null
  if (tableIds.length > 0) {
    let existing = await openOn(ctx, tableIds)
    // A real guest's table always wins over somebody's practice on it.
    if (!practice) {
      await discardPractice(
        ctx,
        existing.filter((e) => e.practice).map((e) => e.id),
      )
      existing = existing.filter((e) => !e.practice)
    } else if (existing.some((e) => !e.practice)) {
      throw conflict('practice_table_real', 'Guests are at this table. Practise on a free one')
    }
    const [first] = existing
    if (first) {
      if (existing.some((e) => e.id !== first.id)) {
        throw conflict('table_taken', 'These tables belong to different orders')
      }
      const { tableId: _table, ...order } = first
      return { order, opened: false }
    }
  }
  const branch = await getBranch(ctx, ctx.branch)
  // The one place where a new order begins, whoever asks: a waiter, a guest, a night's tab, a delivery app.
  if (!practice && !options.continuing) {
    await ctx.services.newOrder?.({
      tx: ctx.tx,
      branchId: ctx.branch,
      closingHour: branch.closingHour,
    })
  }
  const day = businessDay(ctx.now, branch.closingHour)
  const id = ctx.newId()
  const now = ctx.now.toISOString()
  const waiter = ctx.actor.kind === 'user' ? ctx.actor : null
  const order = await ctx.tx
    .insertInto('ordering.guestOrder')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      // Practice has its own numbers, so that the numbers called out to real guests have no holes.
      number: await ctx.nextNumber(`ordering.${practice ? 'practice' : 'order'}.${day}`),
      practice,
      trainingId,
      businessDay: day,
      channel: input.channel,
      status: 'open',
      covers: input.covers ?? null,
      customerName: input.customerName || null,
      phone: input.phone || null,
      address: input.address || null,
      dueAt: input.dueAt ?? null,
      handover: checkHandover(input.handover, input.channel, tableIds),
      car: input.car || null,
      note: input.note || null,
      guestId: input.guestId ?? null,
      allergies: await guestAllergens(ctx, input.guestId),
      reservationId: input.reservationId ?? null,
      waiterId: waiter?.id ?? null,
      waiterName: waiter?.name ?? null,
      feeProfile: json(await feeProfile(ctx, { channel: input.channel })),
      openedAt: now,
      lastVisitAt: now,
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  await seat(ctx, id, tableIds)
  await ensureRestCheck(ctx, id)
  await announce(ctx, order, 'ordering.order_opened', {
    ...about(order, tableIds),
    covers: order.covers,
    ...(order.reservationId ? { reservationId: order.reservationId } : {}),
  })
  await ctx.audit('ordering.opened', {
    entity: 'order',
    entityId: id,
    details: { number: order.number, channel: input.channel, ...(practice ? { practice } : {}) },
  })
  await ctx.live('ordering', { id })
  return { order, opened: true }
}

export async function openFromScreen(ctx: Ctx, input: z.output<typeof OpenOrderInput>): Promise<string> {
  await assertSelling(ctx)
  const { order, opened } = await openOrder(ctx, input)
  if (!opened) await touched(ctx, order.id)
  return order.id
}

/** A car is waited for only by an order that is taken away. */
function checkHandover(handover: Handover | undefined, channel: Channel, tableIds: readonly string[]) {
  if (!handover) return null
  if (tableIds.length > 0 || !TAKEN_AWAY.includes(channel)) {
    throw invalid('handover_at_table', 'Only a takeaway can be handed to a car')
  }
  return handover
}

export async function guestSeen(ctx: Ctx, orderId: string): Promise<void> {
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ guestSeenAt: ctx.now.toISOString() })
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .execute()
  await ctx.live('ordering', { id: orderId })
}

export async function updateOrder(ctx: Ctx, orderId: string, input: z.output<typeof OrderChanges>) {
  const order = await lockOpenOrder(ctx, orderId)
  const { allergies: told, removeAllergies, noteWas, carHere, ...fields } = input
  if ((carHere !== undefined || fields.car !== undefined) && !order.handover) {
    throw conflict('no_car_expected', 'This order is not handed to a car')
  }
  const changes = Object.fromEntries(
    Object.entries({
      ...fields,
      carHereAt: carHere === undefined ? undefined : carHere ? ctx.now.toISOString() : null,
    }).filter(([, v]) => v !== undefined),
  )
  if (noteWas !== undefined && fields.note !== undefined && (order.note ?? '') !== (noteWas ?? '')) {
    throw conflict('note_changed', 'Somebody else changed the note. Look at it again')
  }
  const allergies =
    told || removeAllergies
      ? [...new Set([...order.allergies, ...(told ?? [])])].filter(
          (a) => !removeAllergies?.includes(a as Allergen),
        )
      : undefined
  // What a waiter writes down is theirs to keep, also when a guest had said it first.
  if (told?.length) {
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ statedAllergies: order.statedAllergies.filter((a) => !told.includes(a as Allergen)) })
      .where('id', '=', orderId)
      .execute()
  }
  if (Object.keys(changes).length > 0 || allergies) {
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ ...changes, ...(allergies ? { allergies } : {}) })
      .where('id', '=', orderId)
      .execute()
    if (allergies && allergies.join() !== order.allergies.join()) {
      await ctx.audit('ordering.allergies_set', {
        entity: 'order',
        entityId: orderId,
        details: { number: order.number, allergens: allergies },
      })
      await warnKitchen(ctx, orderId)
    }
  }
  await touched(ctx, orderId)
}

/** Kept on the order too, so the warning stays when the profile is gone. */
async function guestAllergens(ctx: Ctx, guestId: string | null | undefined): Promise<string[]> {
  const guest = guestId ? await guestForOrder(ctx, guestId) : null
  return guest?.allergies.map((a) => a.allergen) ?? []
}

/** The waiter found the guest by name, phone or number. An order keeps the first guest it was given. */
export async function attachFound(ctx: Ctx, orderId: string, guestId: string): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  if (order.guestId === guestId) return
  if (order.guestId) throw conflict('has_guest', 'This order already has a guest')
  if (!(await guestForOrder(ctx, guestId))) throw notFound('Guest')
  await attachGuest(ctx, order, guestId)
  // The guest on a bill earns its points and cashback: who put them there is written down.
  await ctx.audit('ordering.guest_attached', { entity: 'order', entityId: orderId, details: { guestId } })
  await touched(ctx, orderId)
}

export async function attachGuest(ctx: Ctx, order: OrderRow, guestId: string): Promise<void> {
  if (order.guestId) {
    // The order keeps its first guest, but a second one's allergy is at the table too.
    const more = await guestAllergens(ctx, guestId)
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ allergies: [...new Set([...order.allergies, ...more])] })
      .where('id', '=', order.id)
      .execute()
    await warnKitchen(ctx, order.id)
    return
  }
  const allergies = [...new Set([...order.allergies, ...(await guestAllergens(ctx, guestId))])]
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ guestId, allergies })
    .where('id', '=', order.id)
    .execute()
  await warnKitchen(ctx, order.id)
  const tables = await tableIdsOf(ctx, order.id)
  await announce(ctx, order, 'ordering.guest_attached', about({ ...order, guestId }, tables))
}

/** Moves the order to other tables, joins tables to it, or lets one go. */
export async function setTables(ctx: Ctx, orderId: string, wanted: readonly string[]): Promise<void> {
  const tableIds = [...new Set(wanted)]
  await checkTables(ctx, tableIds)
  const before = await tableIdsOf(ctx, orderId)
  await lockTables(ctx, [...new Set([...before, ...tableIds])])
  const order = await lockOpenOrder(ctx, orderId)
  await checkArea(
    ctx,
    tableIds,
    (await loadState(ctx, order)).lines.filter((l) => l.state !== 'removed' && l.state !== 'cancelled'),
  )
  const added = tableIds.filter((id) => !before.includes(id))
  const removed = before.filter((id) => !tableIds.includes(id))
  let sitting = added.length > 0 ? await openOn(ctx, added) : []
  if (!order.practice) {
    await discardPractice(
      ctx,
      sitting.filter((s) => s.practice).map((s) => s.id),
    )
    sitting = sitting.filter((s) => !s.practice)
  }
  if (sitting.length > 0) {
    throw conflict('table_taken', 'Somebody is already sitting there')
  }
  if (removed.length > 0) await release(ctx, orderId, removed)
  await seat(ctx, orderId, added)
  const names = await tableNames(ctx)
  await ctx.audit('ordering.tables_changed', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, from: names(before), to: names(tableIds) },
  })
  await touched(ctx, orderId)
}

/** Closes an order that has nothing left on it. */
export async function closeEmpty(ctx: Ctx, order: OrderRow, reason: string): Promise<void> {
  const tables = await tableIdsOf(ctx, order.id)
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ status: 'cancelled', closedAt: ctx.now.toISOString(), payBy: null })
    .where('id', '=', order.id)
    .execute()
  await release(ctx, order.id)
  // An order that came to nothing does not use up a capped offer.
  await recordUses(ctx, order.id, [])
  await announce(ctx, order, 'ordering.order_cancelled', { ...about(order, tables), reason })
}

/**
 * Whoever is allergic may be among those who move, so the allergies and notes go along with any item; a warning
 * too many is better than one too few. Where food and allergy meet for the first time, a person is asked.
 */
async function carryAllergies(
  ctx: Ctx,
  from: OrderRow,
  to: OrderRow,
  moving: readonly LineRow[],
  there: readonly LineRow[],
  yes: boolean,
): Promise<void> {
  const carried = await allergiesOf(ctx, from)
  const after = [...new Set([...carried, ...(await allergiesOf(ctx, to))])]
  const waiting = await ctx.tx
    .selectFrom('ordering.ticketLine as l')
    .innerJoin('ordering.ticket as t', 't.id', 'l.ticketId')
    .select('l.lineId')
    .where('t.orderId', '=', to.id)
    .where('t.state', '<>', 'served')
    .execute()
  const onTheWay = new Set(waiting.map((w) => w.lineId))
  const stillToEat = there.filter(
    (l) => l.state === 'draft' || l.state === 'pending' || (l.state === 'sent' && onTheWay.has(l.id)),
  )
  await confirmAllergies(ctx, to, [...moving, ...stillToEat], after, yes)
  const note = [...new Set([...(to.note?.split('\n') ?? []), ...(from.note?.split('\n') ?? [])])]
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({
      allergies: [...new Set([...to.allergies, ...carried])],
      note: note.join('\n').slice(-4000) || null,
      signedBy: [...new Set([...to.signedBy, ...from.signedBy])],
    })
    .where('id', '=', to.id)
    .execute()
}

/** Moves items, with their place in the kitchen, to another order. Used to move seats and to merge tables. */
export async function moveLines(
  ctx: Ctx,
  orderId: string,
  input: {
    lineIds: string[]
    toOrderId?: string | undefined
    toTableId?: string | undefined
    confirmAllergy?: boolean
  },
): Promise<{ fromId: string; toId: string }> {
  let toId = input.toOrderId
  if (!toId && input.toTableId) {
    const source = await ctx.tx
      .selectFrom('ordering.guestOrder')
      .select('channel')
      .where('id', '=', orderId)
      .executeTakeFirst()
    if (!source) throw notFound('Order')
    const target = await openOrder(
      ctx,
      { channel: source.channel as Channel, tableIds: [input.toTableId] },
      { continuing: true },
    )
    toId = target.order.id
  }
  if (!toId) throw invalid('target_needed', 'Say where the items go')
  if (toId === orderId) throw invalid('same_order', 'These items are already there')
  const locked = new Map<string, OrderRow>()
  for (const id of [orderId, toId].sort()) locked.set(id, await lockOpenOrder(ctx, id))
  const from = locked.get(orderId) as OrderRow
  const to = locked.get(toId) as OrderRow
  assertNotAwaitingPayment(from)
  assertNotAwaitingPayment(to)

  const fromState = await loadState(ctx, from)
  const toState = await loadState(ctx, to)
  const movable = fromState.lines.filter((l) => l.state !== 'removed' && l.state !== 'cancelled')
  const lines = movable.filter((l) => input.lineIds.includes(l.id))
  if (lines.length !== new Set(input.lineIds).size) throw notFound('Item')
  assertUnpaid(fromState, input.lineIds)
  await checkArea(ctx, await tableIdsOf(ctx, to.id), lines)
  const everything = lines.length === movable.length && !hasPayments(fromState)
  await carryAllergies(ctx, from, to, lines, toState.lines, input.confirmAllergy ?? false)
  await resetSplit(ctx, fromState)
  await resetSplit(ctx, toState)

  const ids = lines.map((l) => l.id)
  const offset = toState.lines.length
  for (const [i, line] of lines.entries()) {
    await ctx.tx
      .updateTable('ordering.orderLine')
      .set({ orderId: to.id, position: offset + i + 1 })
      .where('id', '=', line.id)
      .execute()
  }
  await ctx.tx.updateTable('ordering.discount').set({ orderId: to.id }).where('lineId', 'in', ids).execute()

  const onTickets = await ctx.tx
    .selectFrom('ordering.ticketLine as l')
    .innerJoin('ordering.ticket as t', 't.id', 'l.ticketId')
    .select(['l.id', 'l.lineId', 'l.ticketId'])
    .where('t.orderId', '=', from.id)
    .execute()
  for (const ticketId of new Set(onTickets.filter((l) => ids.includes(l.lineId)).map((l) => l.ticketId))) {
    const all = onTickets.filter((l) => l.ticketId === ticketId)
    const moving = all.filter((l) => ids.includes(l.lineId))
    if (moving.length === all.length) {
      await ctx.tx.updateTable('ordering.ticket').set({ orderId: to.id }).where('id', '=', ticketId).execute()
      continue
    }
    const {
      createdAt: _c,
      updatedAt: _u,
      rowVersion: _v,
      rowNode: _n,
      ...ticket
    } = await ctx.tx
      .selectFrom('ordering.ticket')
      .selectAll()
      .where('id', '=', ticketId)
      .executeTakeFirstOrThrow()
    const copy = ctx.newId()
    await ctx.tx
      .insertInto('ordering.ticket')
      .values({ ...ticket, id: copy, orderId: to.id })
      .execute()
    await ctx.tx
      .updateTable('ordering.ticketLine')
      .set({ ticketId: copy })
      .where(
        'id',
        'in',
        moving.map((m) => m.id),
      )
      .execute()
  }
  await ensureRestCheck(ctx, to.id)
  await warnKitchen(ctx, to.id)
  await markChanged(ctx, from)
  await markChanged(ctx, to)

  const details = {
    items: lines.map((l) => ({ name: l.name, qty: l.qty })),
    from: from.number,
    to: to.number,
  }
  await ctx.audit('ordering.items_moved', { entity: 'order', entityId: from.id, details })
  await ctx.audit('ordering.items_moved', { entity: 'order', entityId: to.id, details })

  if (everything) {
    // Everything went: the parties are one now.
    if (from.covers) {
      await ctx.tx
        .updateTable('ordering.guestOrder')
        .set({ covers: (to.covers ?? 0) + from.covers })
        .where('id', '=', to.id)
        .execute()
    }
    if (from.guestId && !to.guestId) {
      await ctx.tx
        .updateTable('ordering.guestOrder')
        .set({ guestId: from.guestId })
        .where('id', '=', to.id)
        .execute()
      await announce(
        ctx,
        to,
        'ordering.guest_attached',
        about({ ...to, guestId: from.guestId }, await tableIdsOf(ctx, to.id)),
      )
    }
    await assertDepositAnswered(ctx, from.id, { orderOnly: true })
    await closeEmpty(ctx, from, 'merged')
  }
  await touched(ctx, from.id)
  await touched(ctx, to.id)
  return { fromId: from.id, toId: to.id }
}

export async function handOver(ctx: Ctx, orderId: string, userId: string): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  const person = (await listNames(ctx)).find((p) => p.id === userId && p.active)
  if (!person) throw notFound('Person')
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ waiterId: person.id, waiterName: person.name })
    .where('id', '=', orderId)
    .execute()
  await ctx.audit('ordering.handed_over', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, from: order.waiterName, name: person.name },
  })
  await touched(ctx, orderId)
}

export async function activeStaff(ctx: Ctx) {
  return (await listNames(ctx)).filter((p) => p.active).map(({ active: _active, ...p }) => p)
}

export async function cancelOrder(
  ctx: Ctx,
  orderId: string,
  input: { reason: string; made: boolean; deposit?: 'keep' | 'give_back' | undefined },
): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  const state = await loadState(ctx, order)
  if (hasPayments(state)) throw conflict('already_paid', 'Money was already taken for this')
  // A fee is on the bill like a sent line, but the kitchen never had it.
  const isFee = (l: (typeof state.lines)[number]) => !l.chargeable && l.state === 'sent' && !l.sentAt
  const sent = state.lines.filter((l) => l.state === 'sent' && !isFee(l))
  if (sent.length > 0) await ctx.allow('ordering.void_sent')
  await voidSent(ctx, order, sent, input)
  await resetSplit(ctx, state)
  const unsent = state.lines.filter((l) => l.state === 'draft' || l.state === 'pending' || isFee(l))
  if (unsent.length > 0) {
    await ctx.tx
      .updateTable('ordering.orderLine')
      .set({ state: 'removed' })
      .where(
        'id',
        'in',
        unsent.map((l) => l.id),
      )
      .execute()
  }
  if (!order.practice) await giveBack(ctx, unsent)
  await ctx.audit('ordering.cancelled', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, reason: input.reason },
  })
  // A person calling it off says what happens to its deposit; a job that does so leaves it on the till's list.
  if (ctx.actor.kind === 'user') {
    if (input.deposit) {
      await answerDeposits(ctx, orderId, { useOnBill: false, choice: input.deposit, reason: input.reason })
    }
    await assertDepositAnswered(ctx, orderId, { orderOnly: true })
  }
  await closeEmpty(ctx, order, input.reason)
  await assertWaitingCovered(ctx, orderId)
  await ctx.live('ordering', { id: orderId })
}

/** The table wants to pay. The table QR package calls this too. */
export async function requestBill(ctx: Ctx, orderId: string): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ billAskedAt: order.billAskedAt ?? ctx.now.toISOString() })
    .where('id', '=', orderId)
    .execute()
  await touched(ctx, orderId)
}

/** Where a party paid and left in the last few hours, and nobody has sat down or cleared since. */
async function tablesToClear(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('ordering.orderTable as t')
    .innerJoin('ordering.guestOrder as o', 'o.id', 't.orderId')
    .select('t.tableId')
    .distinct()
    .where('t.branchId', '=', ctx.branch)
    .where('o.status', '=', 'closed')
    .where('o.practice', '=', false)
    .where('t.clearedAt', 'is', null)
    .where('t.releasedAt', '>', new Date(ctx.now.getTime() - 3 * 3_600_000).toISOString())
    .execute()
  return rows.map((r) => r.tableId)
}

export async function clearTable(ctx: Ctx, tableId: string): Promise<void> {
  await assertInCharge(ctx)
  await markCleared(ctx, [tableId])
  await ctx.live('ordering', { id: tableId })
}

const markCleared = (ctx: Ctx, tableIds: readonly string[]) =>
  ctx.tx
    .updateTable('ordering.orderTable')
    .set({ clearedAt: ctx.now.toISOString() })
    .where('branchId', '=', ctx.branch)
    .where('tableId', 'in', [...tableIds])
    .where('releasedAt', 'is not', null)
    .where('clearedAt', 'is', null)
    .execute()

/** Open orders, and what has been paid but not yet handed over. */
export async function board(ctx: Ctx): Promise<{ orders: OrderSummary[]; toClear: string[] }> {
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where((eb) =>
      eb.or([
        eb('status', '=', 'open'),
        eb.and([
          eb('status', '=', 'closed'),
          eb(
            'id',
            'in',
            eb
              .selectFrom('ordering.ticket')
              .select('orderId')
              .where('branchId', '=', ctx.branch)
              .where('state', '=', 'ready')
              .where('readyAt', '>', new Date(ctx.now.getTime() - 3 * 3_600_000).toISOString()),
          ),
        ]),
        // Paid from the guest's phone and closed by it: it stays until somebody has seen that it came.
        eb.and([
          eb('status', '=', 'closed'),
          eb('guestNewsAt', '>', new Date(ctx.now.getTime() - 3 * 3_600_000).toISOString()),
          eb.or([eb('guestSeenAt', 'is', null), eb('guestSeenAt', '<', eb.ref('guestNewsAt'))]),
        ]),
      ]),
    )
    .orderBy('openedAt')
    .execute()
  const states = await loadStates(ctx, orders)
  const ids = orders.map((o) => o.id)
  const tickets = ids.length
    ? await ctx.tx
        .selectFrom('ordering.ticket')
        .select(['id', 'orderId', 'state', 'firedAt', 'prepMinutes'])
        .where('orderId', 'in', ids)
        .execute()
    : []
  const unsent = await unsentOf(ctx, ids)
  const settings = await readSettings(ctx)
  const { lateAfterMinutes, tableMinutes } = settings
  const limits = { ...settings, screenInUse: await screenInUse(ctx) }
  const now = ctx.now.toISOString()
  const ticketsOf = Map.groupBy(tickets, (t) => t.orderId)
  // A paid order has let its tables go, and its food still has to find them.
  const closed = orders.filter((o) => o.status === 'closed').map((o) => o.id)
  const seats = closed.length
    ? await ctx.tx
        .selectFrom('ordering.orderTable')
        .select(['orderId', 'tableId'])
        .where('orderId', 'in', closed)
        .execute()
    : []
  const names = await tableNames(ctx)
  const unsure = await billsInDoubt(ctx)
  return {
    toClear: await tablesToClear(ctx),
    orders: states.map(({ order, tableIds, checks, lines }): OrderSummary => {
      const own = ticketsOf.get(order.id) ?? []
      const onBill = lines.filter(billable)
      // A bill with nothing to pay, such as a meal given free, still waits to be closed.
      const waiting = checks.filter((c) => c.row.status === 'open' && c.shares.length > 0)
      return {
        id: order.id,
        number: order.number,
        unsent: order.status === 'open' ? (unsent.get(order.id) ?? []) : [],
        channel: order.channel as Channel,
        practice: order.practice,
        tableIds: order.status === 'open' ? tableIds : [],
        servedTables: names(seats.filter((s) => s.orderId === order.id).map((s) => s.tableId)),
        covers: order.covers,
        handover: order.handover as Handover | null,
        car: order.car,
        carHereAt: order.carHereAt,
        customerName: order.customerName,
        waiterName: order.waiterName,
        state: own.some((t) => t.state === 'ready')
          ? 'food_ready'
          : order.billAskedAt
            ? 'bill_asked'
            : own.length > 0 && own.every((t) => t.state === 'served')
              ? 'served'
              : onBill.some((l) => l.state === 'sent')
                ? 'ordered'
                : 'seated',
        pending: lines.filter((l) => l.state === 'pending').length,
        waiting:
          order.status === 'open' && tableIds.length > 0 && !order.practice
            ? (overdue({ ...order, ordered: lines.some((l) => l.state !== 'removed') }, own, ctx.now, limits)
                ?.waiting ?? null)
            : null,
        late: own.some(
          (t) =>
            (t.state === 'new' || t.state === 'preparing') &&
            t.firedAt !== null &&
            dueBy(t.firedAt, t.prepMinutes, lateAfterMinutes) < now,
        ),
        guestNewsAt: unseenNews(order),
        leaveBy: order.leaveBy,
        // A time of its own, from a booking or from staff, counts before the venue's usual one.
        overTime:
          order.status === 'open' &&
          (order.leaveBy
            ? Date.parse(order.leaveBy) < ctx.now.getTime()
            : tableMinutes > 0 && Date.parse(order.openedAt) + tableMinutes * 60_000 < ctx.now.getTime()),
        openedAt: order.openedAt,
        lastVisitAt: order.lastVisitAt,
        dueAt: order.dueAt,
        totalFils: sumTotals(checks).totalFils,
        toPayFils: waiting.length ? waiting.reduce((sum, c) => sum + c.openFils, 0) : null,
        paymentUnsure: checks.some((c) => unsure.has(c.row.id)),
        payBy: order.status === 'open' ? order.payBy : null,
      }
    }),
  }
}

/** The items sold most in the last two weeks, best first. */
export async function popularItems(ctx: Ctx): Promise<string[]> {
  const { popularThisHour } = await readSettings(ctx)
  if (!popularThisHour) return mostSold(ctx, { days: 14, limit: 12 })
  // An hour either side: one quiet hour does not make a list.
  const now = await mostSold(ctx, { days: 28, limit: 20, nearThisHour: true })
  if (now.length === 20) return now
  const rest = await mostSold(ctx, { days: 14, limit: 20 })
  return [...new Set([...now, ...rest])].slice(0, 20)
}

/** What this branch sent to be made, the most first. */
async function mostSold(
  ctx: Ctx,
  of: { days: number; limit: number; nearThisHour?: boolean },
): Promise<string[]> {
  let query = ctx.tx
    .selectFrom('ordering.orderLine')
    .select('menuItemId')
    .where('branchId', '=', ctx.branch)
    .where('sentAt', '>', new Date(ctx.now.getTime() - of.days * 86_400_000).toISOString())
    .where('orderId', 'not in', (eb) =>
      eb.selectFrom('ordering.guestOrder').select('id').where('practice', '=', true),
    )
    .where('state', '=', 'sent')
  if (of.nearThisHour) {
    // Hours apart around the clock, so that midnight is next to eleven at night.
    const hour = sql<number>`extract(hour from sent_at at time zone 'Asia/Dubai')::int`
    const now = sql<number>`extract(hour from ${ctx.now.toISOString()}::timestamptz at time zone 'Asia/Dubai')::int`
    query = query.where(sql<boolean>`((${hour} - ${now} + 24) % 24) in (23, 0, 1)`)
  }
  const rows = await query
    .groupBy('menuItemId')
    .orderBy((eb) => eb.fn.sum('qty'), 'desc')
    .orderBy('menuItemId')
    .limit(of.limit)
    .execute()
  return rows.map((r) => r.menuItemId)
}
