import type { EventPayload } from '@mubinflow/contracts'
import { orderingApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { AppError } from '../../../platform/errors.ts'
import { branchesRunHere, runsThisBranch } from '../../../platform/responsibility.ts'
import { guestForOrder } from '../../guests/index.ts'
import { attachGuest, cancelOrder, openOrder } from './orders.ts'

/** A booked party sat down: their tables get an order with the guest and the number of people. */
async function mayOpenOrder(ctx: Ctx): Promise<boolean> {
  try {
    await ctx.services.entitlement?.({
      endpoint: orderingApi.openOrder,
      companyId: ctx.companyId,
      closingHour: null,
      branchId: ctx.branch,
    })
    return true
  } catch (error) {
    if (error instanceof AppError && error.code === 'selling_stopped') return false
    throw error
  }
}

export async function openForReservation(
  ctx: Ctx,
  booking: EventPayload<'reservations.arrived'>,
): Promise<void> {
  if (!ctx.branchId || booking.tableIds.length === 0 || !(await runsThisBranch(ctx))) return
  await ctx.lock(`ordering.reservation:${booking.reservationId}`)
  const done = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('reservationId', '=', booking.reservationId)
    .executeTakeFirst()
  if (done) return
  // Seating opens an order by itself, so the account is asked here as for any new order.
  if (!(await mayOpenOrder(ctx))) return
  const { order, opened } = await openOrder(ctx, {
    channel: 'waiter',
    tableIds: booking.tableIds,
    covers: booking.partySize || null,
    customerName: booking.name,
    guestId: booking.guestId,
    reservationId: booking.reservationId,
  })
  // Somebody seated them first: the booking is added to that order.
  if (!opened) {
    if (booking.guestId) await attachGuest(ctx, order, booking.guestId)
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({
        covers: order.covers ?? (booking.partySize || null),
        customerName: order.customerName ?? booking.name,
        ...(order.reservationId ? {} : { reservationId: booking.reservationId }),
      })
      .where('id', '=', order.id)
      .execute()
    await ctx.live('ordering', { id: order.id })
  }
}

/**
 * The host says the party is gone. An order with nothing on it would keep their table taken, so it is closed.
 * One with anything ordered stays until it is paid or cancelled.
 */
export async function dropEmptyOrder(ctx: Ctx, booking: EventPayload<'reservations.left'>): Promise<void> {
  if (!ctx.branchId || !(await runsThisBranch(ctx))) return
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('reservationId', '=', booking.reservationId)
    .where('status', '=', 'open')
    .forUpdate()
    .executeTakeFirst()
  if (!order) return
  const line = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select('id')
    .where('orderId', '=', order.id)
    .where('state', '!=', 'removed')
    .executeTakeFirst()
  if (!line) await cancelOrder(ctx, order.id, { reason: 'Left without ordering', made: false })
}

// Only the server in charge of a branch changes its orders. Another one does the same when it hears of it.

export async function moveGuest(ctx: Ctx, fromId: string, intoId: string): Promise<void> {
  const branches = await branchesRunHere(ctx)
  if (branches.length === 0) return
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ guestId: intoId })
    .where('guestId', '=', fromId)
    .where('branchId', 'in', branches)
    .execute()
}

/** "Layla: no salt" without "Layla: ". */
const unsigned = (note: string | null, names: readonly string[]) =>
  note
    ?.split('\n')
    .map((line) => {
      const name = names.find((n) => line.startsWith(`${n}: `))
      return name ? line.slice(name.length + 2) : line
    })
    .join('\n') ?? null

/**
 * Takes a person off their orders. While the food is still being made the allergens stay, as nobody's: the
 * kitchen must not lose the warning. Finished orders lose them too.
 */
export async function forgetGuest(ctx: Ctx, guestId: string): Promise<void> {
  const branches = await branchesRunHere(ctx)
  if (branches.length === 0) return
  // Their name and number are taken off the phones they ordered from too.
  await ctx.tx
    .updateTable('ordering.guestVisit')
    .set({ guestId: null, name: null, phoneHash: null, phoneSealed: null, phoneSentTo: [] })
    .where('guestId', '=', guestId)
    .where('branchId', 'in', branches)
    .execute()
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('guestId', '=', guestId)
    .where('branchId', 'in', branches)
    .orderBy('id')
    .forUpdate()
    .execute()
  const profile = orders.length > 0 ? await guestForOrder(ctx, guestId) : null
  for (const order of orders) {
    const open = order.status === 'open'
    const names = order.signedBy
    const conflicts = open
      ? await ctx.tx
          .selectFrom('ordering.orderLine')
          .select('allergyConflicts')
          .where('orderId', '=', order.id)
          .execute()
      : []
    const allergies = open
      ? [
          ...new Set([
            ...order.allergies,
            ...(profile?.allergies.map((a) => a.allergen) ?? []),
            ...conflicts.flatMap((l) => l.allergyConflicts),
          ]),
        ]
      : []
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({
        guestId: null,
        customerName: null,
        phone: null,
        address: null,
        allergies,
        note: open ? unsigned(order.note, names) : null,
        signedBy: [],
      })
      .where('id', '=', order.id)
      .execute()
    if (names.length > 0) {
      await ctx.tx
        .updateTable('ordering.orderLine')
        .set({ addedBy: 'Guest' })
        .where('orderId', '=', order.id)
        .where('addedBy', 'in', names)
        .execute()
    }
    if (!open) {
      await ctx.tx
        .updateTable('ordering.orderLine')
        .set({ allergyConflicts: [] })
        .where('orderId', '=', order.id)
        .execute()
    }
    await ctx.inBranch(order.branchId).live('ordering', { id: order.id })
  }
}
