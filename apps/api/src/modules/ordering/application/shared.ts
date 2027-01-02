import type { Allergen, EventPayload, OrderGuest } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { listTables } from '../../floor/index.ts'
import { guestForOrder } from '../../guests/index.ts'
import { knownAllergies, type OrderRow } from './state.ts'

/** The part every ordering event carries. */
export function about(order: OrderRow, tableIds: string[]): EventPayload<'ordering.guest_attached'> {
  return {
    orderId: order.id,
    channel: order.channel as EventPayload<'ordering.guest_attached'>['channel'],
    guestId: order.guestId,
    tableIds,
    businessDay: order.businessDay,
  }
}

export async function tableIdsOf(ctx: Ctx, orderId: string): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('ordering.orderTable')
    .select('tableId')
    .where('orderId', '=', orderId)
    .where('releasedAt', 'is', null)
    .execute()
  return rows.map((r) => r.tableId)
}

export async function tableNames(ctx: Ctx): Promise<(ids: readonly string[]) => string[]> {
  const names = new Map((await listTables(ctx)).map((t) => [t.id, t.name]))
  return (ids) => ids.flatMap((id) => names.get(id) ?? [])
}

export async function guestOf(ctx: Ctx, order: Pick<OrderRow, 'guestId'>): Promise<OrderGuest | null> {
  return order.guestId ? guestForOrder(ctx, order.guestId) : null
}

/** Every allergy known for the order: told to the waiter, or on the guest's profile. */
export async function allergiesOf(ctx: Ctx, order: OrderRow): Promise<Allergen[]> {
  const guest = await guestOf(ctx, order)
  return knownAllergies(order, guest?.allergies.map((a) => a.allergen) ?? [])
}

/** Tells open screens, and notes that somebody looked after the table. */
export async function touched(ctx: Ctx, orderId: string): Promise<void> {
  if (ctx.actor.kind === 'user') {
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ lastVisitAt: ctx.now.toISOString() })
      .where('id', '=', orderId)
      .execute()
  }
  await ctx.live('ordering', { id: orderId })
}

/**
 * The first person who takes something for a table is its waiter. Tables seated by the host, or opened by a guest's
 * phone, have none until then.
 */
export async function takeOn(ctx: Ctx, order: OrderRow): Promise<void> {
  if (order.waiterId || ctx.actor.kind !== 'user') return
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ waiterId: ctx.actor.id, waiterName: ctx.actor.name })
    .where('id', '=', order.id)
    .execute()
}

/** Something changed after the guest saw a bill. Shown in the history and on the activity log. */
export async function markChanged(ctx: Ctx, order: OrderRow): Promise<{ afterBill: boolean }> {
  if (!order.billPrintedAt) return { afterBill: false }
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ changedAfterBill: true })
    .where('id', '=', order.id)
    .execute()
  return { afterBill: true }
}
