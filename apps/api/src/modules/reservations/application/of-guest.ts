import type { ReservationStatus } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

/** A guest's bookings in every branch, newest first, each with the token of the guest's own page. */
export async function bookingsOfGuests(ctx: Ctx, guestIds: string[], limit: number) {
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['id', 'linkKey', 'branchId', 'startsAt', 'partySize', 'status'])
    .where('guestId', 'in', guestIds)
    .orderBy('startsAt', 'desc')
    .limit(limit)
    .execute()
  return rows.map((r) => ({
    manageToken: `${r.id}.${r.linkKey}`,
    branchId: r.branchId,
    at: new Date(r.startsAt).toISOString(),
    partySize: r.partySize,
    status: r.status as ReservationStatus,
  }))
}
