import type { EventPayload } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { attachGuest, openOrder } from './orders.ts'

/** A booked party sat down: their tables get an order with the guest and the number of people. */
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

/** The branches with orders of this guest that this server may write. Another server looks after its own. */
async function ownBranchesWith(ctx: Ctx, guestId: string): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('branchId')
    .distinct()
    .where('guestId', '=', guestId)
    .execute()
  const own: string[] = []
  for (const { branchId } of rows) {
    if (await runsThisBranch(ctx.inBranch(branchId))) own.push(branchId)
  }
  return own
}

export async function moveGuest(ctx: Ctx, fromId: string, intoId: string): Promise<void> {
  const branches = await ownBranchesWith(ctx, fromId)
  if (branches.length === 0) return
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ guestId: intoId })
    .where('guestId', '=', fromId)
    .where('branchId', 'in', branches)
    .execute()
}

export async function forgetGuest(ctx: Ctx, guestId: string): Promise<void> {
  const branches = await ownBranchesWith(ctx, guestId)
  if (branches.length === 0) return
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ guestId: null, customerName: null, phone: null, address: null, allergies: [] })
    .where('guestId', '=', guestId)
    .where('branchId', 'in', branches)
    .execute()
}
