import type { Allergen, EventPayload, OrderGuest } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { listTables } from '../../floor/index.ts'
import { guestForOrder } from '../../guests/index.ts'
import { moneyWaiting } from '../../payments/index.ts'
import { knownAllergies, type OrderRow } from './state.ts'
import { assertWaitingCovered } from './waiting-money.ts'

/** The part every ordering event carries. */
/** What a guest ordered that nobody of the staff has looked at yet. */
export const unseenNews = (row: { guestNewsAt: string | null; guestSeenAt: string | null }) =>
  row.guestNewsAt && (!row.guestSeenAt || row.guestSeenAt < row.guestNewsAt) ? row.guestNewsAt : null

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

/** The floor area the order sits in: that of its first table. */
export async function areaOf(ctx: Ctx, tableIds: readonly string[]): Promise<string | undefined> {
  if (tableIds.length === 0) return undefined
  return (await listTables(ctx)).find((t) => t.id === tableIds[0])?.areaId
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
type OrderWatcher = (ctx: Ctx, orderId: string) => Promise<void>

const watchers = new Map<string, OrderWatcher>()
/** The orders a watcher is working on right now, so that its own changes do not call it again. */
const watched = new WeakMap<Ctx, Set<string>>()

/**
 * Runs inside the same transaction after anything on an order changed, for a module whose figures on a bill
 * depend on the rest of it, such as a minimum spend. It must not refuse the change.
 */
export function onOrderChanged(name: string, watch: OrderWatcher): void {
  watchers.set(name, watch)
}

async function watch(ctx: Ctx, orderId: string): Promise<void> {
  const busy = watched.get(ctx) ?? new Set<string>()
  if (busy.has(orderId)) return
  watched.set(ctx, busy.add(orderId))
  try {
    for (const watcher of watchers.values()) await watcher(ctx, orderId)
  } finally {
    busy.delete(orderId)
  }
}

/**
 * A payment came to nothing: offers that stood still for the part of a split it was to pay follow the order again.
 * Any bill of the order may be the last one waited for, also the one that holds the rest.
 */
export async function partNotPaid(ctx: Ctx, checkId: string): Promise<void> {
  const check = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('orderId')
    .where('id', '=', checkId)
    .where('status', '=', 'open')
    .executeTakeFirst()
  if (!check) return
  // Another part may still be waited for, and a watcher could be refused: the answer of this payment must be kept.
  const checks = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select('id')
    .where('orderId', '=', check.orderId)
    .execute()
  const waiting = await moneyWaiting(ctx)
  if (checks.some((c) => waiting.has(c.id))) return
  await watch(ctx, check.orderId)
  await ctx.live('ordering', { id: check.orderId })
}

export async function touched(
  ctx: Ctx,
  orderId: string,
  /** Money is being written down: the payment that settles still counts as waiting, and nothing got smaller. */
  settling = false,
): Promise<void> {
  await watch(ctx, orderId)
  // After the offers and charges that follow the order: what they changed counts too.
  if (!settling) await assertWaitingCovered(ctx, orderId)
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

/** The moment an order is wanted, when that is still ahead. */
export const wantedLater = (ctx: Ctx, order: { dueAt: string | null }): Date | undefined => {
  const due = order.dueAt ? new Date(order.dueAt) : undefined
  return due && due > ctx.now ? due : undefined
}
