import type { GuestNeed, ReservationStatus } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { WITHOUT_THE_PERSON } from './forgotten.ts'

/**
 * A guest's bookings in every branch, newest first, each with the token of the guest's own page.
 * provenPhone: a number the guest has shown to be theirs. Bookings typed with it before that joined no profile;
 * they are listed, and still join none.
 */
export async function bookingsOfGuests(ctx: Ctx, guestIds: string[], limit: number, provenPhone: string) {
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['id', 'linkKey', 'branchId', 'startsAt', 'partySize', 'status'])
    .where((eb) =>
      eb.or([
        eb('guestId', 'in', guestIds),
        eb.and([eb('guestId', 'is', null), eb('phone', '=', provenPhone)]),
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

/** What the guest said they need the last time they booked, so that it is told once. */
export async function needsOfGuests(ctx: Ctx, guestIds: string[], provenPhone: string): Promise<GuestNeed[]> {
  const last = await ctx.tx
    .selectFrom('reservations.reservation')
    .select('needs')
    .where((eb) =>
      eb.or([
        eb('guestId', 'in', guestIds),
        eb.and([eb('guestId', 'is', null), eb('phone', '=', provenPhone)]),
      ]),
    )
    .orderBy('createdAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  return (last?.needs ?? []) as GuestNeed[]
}

/** For a guest who has their data deleted: the person goes from the bookings no profile holds, too. */
export async function forgetUnlinkedBookings(ctx: Ctx, provenPhone: string): Promise<void> {
  await ctx.tx.deleteFrom('reservations.wanted').where('phone', '=', provenPhone).execute()
  await ctx.tx
    .updateTable('reservations.reservation')
    .set(WITHOUT_THE_PERSON)
    .where('guestId', 'is', null)
    .where('phone', '=', provenPhone)
    .execute()
}

/** Who a booking says it was, for something they left at the table. Null once they are forgotten. */
export async function bookingContact(
  ctx: Ctx,
  id: string,
): Promise<{ name: string; phone: string | null; language: 'en' | 'ar' } | null> {
  const row = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['name', 'phone', 'language'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row || row.name === '—') return null
  return { name: row.name, phone: row.phone, language: row.language as 'en' | 'ar' }
}
