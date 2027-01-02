import type { BodyOf, FoundGuest, FoundItem, FoundStatus, foundApi } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import { listTables } from '../../floor/index.ts'
import { guestContact } from '../../guests/index.ts'
import { getBranch } from '../../identity/index.ts'
import { bookingContact } from '../../reservations/index.ts'
import { assertInCharge } from './state.ts'

/** How many done records are shown, newest first. */
const SHOWN = 100

export async function foundItems(ctx: Ctx, show: 'kept' | 'done'): Promise<{ items: FoundItem[] }> {
  const rows = await ctx.tx
    .selectFrom('ordering.foundItem')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('status', show === 'kept' ? '=' : '!=', 'kept')
    .orderBy('foundAt', 'desc')
    .$if(show === 'done', (q) => q.limit(SHOWN))
    .execute()
  const names = new Map(rows.length ? (await listTables(ctx)).map((t) => [t.id, t.name]) : [])
  return {
    items: rows.map((r) => ({
      id: r.id,
      what: r.what,
      foundAt: r.foundAt,
      foundBy: r.foundBy,
      tableId: r.tableId,
      tableName: r.tableId ? (names.get(r.tableId) ?? null) : null,
      place: r.place,
      photoFileId: r.photoFileId,
      status: r.status as FoundStatus,
      askedAt: r.askedAt,
      askedBy: r.askedBy,
      note: r.note,
      closedAt: r.closedAt,
    })),
  }
}

export async function logFound(ctx: Ctx, input: BodyOf<typeof foundApi.log>): Promise<{ ok: true }> {
  await assertInCharge(ctx)
  if (input.tableId && !(await listTables(ctx)).some((t) => t.id === input.tableId)) throw notFound('Table')
  // A photo of somebody's things is for the staff, never for anybody with the address.
  if (input.photoFileId) await protectFile(ctx, input.photoFileId, 'ordering.take_orders')
  const added = await ctx.tx
    .insertInto('ordering.foundItem')
    .values({
      id: input.id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      what: input.what,
      foundAt: ctx.now.toISOString(),
      businessDay: businessDay(ctx.now, (await getBranch(ctx)).closingHour),
      foundBy: ctx.actor.name,
      tableId: input.tableId,
      place: input.place || null,
      photoFileId: input.photoFileId,
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (added) {
    await ctx.audit('ordering.found_logged', { entity: 'found_item', entityId: input.id })
    await ctx.live('ordering.found', { id: input.id })
  }
  return { ok: true }
}

async function itemOf(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('ordering.foundItem')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Found item')
  return row
}

/** The parties of that business day at that table, the latest first: one of them left it. */
export async function whoSatThere(ctx: Ctx, id: string): Promise<{ guests: FoundGuest[] }> {
  const item = await itemOf(ctx, id)
  if (!item.tableId) return { guests: [] }
  const orders = await ctx.tx
    .selectFrom('ordering.orderTable as t')
    .innerJoin('ordering.guestOrder as o', 'o.id', 't.orderId')
    .select([
      'o.id',
      'o.number',
      'o.openedAt',
      'o.closedAt',
      'o.waiterName',
      'o.customerName',
      'o.phone',
      'o.guestId',
      'o.reservationId',
    ])
    .where('o.branchId', '=', ctx.branch)
    .where('t.tableId', '=', item.tableId)
    .where('o.businessDay', '=', item.businessDay)
    .where('o.openedAt', '<=', item.foundAt)
    .where('o.status', '!=', 'cancelled')
    .orderBy('o.openedAt', 'desc')
    .limit(6)
    .execute()
  const guests: FoundGuest[] = []
  for (const order of orders) {
    const profile = order.guestId ? await guestContact(ctx, { id: order.guestId }) : null
    const booked = order.reservationId ? await bookingContact(ctx, order.reservationId) : null
    guests.push({
      orderId: order.id,
      orderNumber: order.number,
      from: order.openedAt,
      to: order.closedAt,
      waiterName: order.waiterName,
      name: order.customerName ?? profile?.name ?? booked?.name ?? null,
      phone: order.phone ?? profile?.phone ?? booked?.phone ?? null,
      language: profile?.language ?? booked?.language ?? 'en',
    })
  }
  return { guests }
}

/** Noted who asked and when, so that a guest is not asked twice by two people. */
export async function markAsked(ctx: Ctx, id: string, orderId: string): Promise<{ ok: true }> {
  await assertInCharge(ctx)
  await itemOf(ctx, id)
  await ctx.tx
    .updateTable('ordering.foundItem')
    .set({ askedAt: ctx.now.toISOString(), askedBy: ctx.actor.name, askedOrderId: orderId })
    .where('id', '=', id)
    .execute()
  await ctx.audit('ordering.found_asked', { entity: 'found_item', entityId: id, details: { orderId } })
  await ctx.live('ordering.found', { id })
  return { ok: true }
}

export async function closeFound(
  ctx: Ctx,
  id: string,
  input: BodyOf<typeof foundApi.close>,
): Promise<{ ok: true }> {
  await assertInCharge(ctx)
  const item = await itemOf(ctx, id)
  if (item.status !== 'kept') throw conflict('found_closed', 'This has been dealt with already')
  await ctx.tx
    .updateTable('ordering.foundItem')
    .set({
      status: input.status,
      note: input.note || null,
      closedAt: ctx.now.toISOString(),
      closedBy: ctx.actor.name,
    })
    .where('id', '=', id)
    .execute()
  await ctx.audit('ordering.found_closed', {
    entity: 'found_item',
    entityId: id,
    details: { status: input.status },
  })
  await ctx.live('ordering.found', { id })
  return { ok: true }
}
