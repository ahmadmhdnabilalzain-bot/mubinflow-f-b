import type { EventPayload } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { attachGuest, openOrder } from './orders.ts'

/** A booked party sat down: their tables get an order with the guest and the number of people. */
export async function openForReservation(
  ctx: Ctx,
  booking: EventPayload<'reservations.arrived'>,
): Promise<void> {
  if (!ctx.branchId || booking.tableIds.length === 0) return
  await ctx.lock(`ordering.reservation:${booking.reservationId}`)
  const done = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('reservationId', '=', booking.reservationId)
    .executeTakeFirst()
  if (done) return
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

export async function moveGuest(ctx: Ctx, fromId: string, intoId: string): Promise<void> {
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ guestId: intoId })
    .where('guestId', '=', fromId)
    .execute()
}

export async function forgetGuest(ctx: Ctx, guestId: string): Promise<void> {
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ guestId: null, customerName: null, phone: null, address: null, allergies: [] })
    .where('guestId', '=', guestId)
    .execute()
}
