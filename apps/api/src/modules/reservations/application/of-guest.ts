import type { ReservationStatus } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

/**
 * A guest's bookings in every branch, newest first, each with the token of the guest's own page. `provenNumber`: the
 * guest has just shown the number is theirs, so bookings typed with it that joined no profile are theirs to see too.
 */
export async function bookingsOfGuests(ctx: Ctx, guestIds: string[], limit: number, provenNumber?: string) {
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['id', 'linkKey', 'branchId', 'startsAt', 'partySize', 'status'])
    .where((eb) =>
      eb.or([
        eb('guestId', 'in', guestIds),
        ...(provenNumber ? [eb.and([eb('guestId', 'is', null), eb('phone', '=', provenNumber)])] : []),
      ]),
    )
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
