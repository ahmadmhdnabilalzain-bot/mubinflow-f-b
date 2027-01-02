import type { BookingBrief, Caller, VisitBrief } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { guestContact, lookupGuests } from '../../guests/index.ts'
import { getBranch } from '../../identity/index.ts'

/** Who a number is: the guest, what they cannot eat, their bookings here and what they had before. */
export async function callerOf(
  ctx: Ctx,
  thread: { id: string; phone: string; name: string | null },
): Promise<Caller> {
  const known = await guestContact(ctx, { phone: thread.phone })
  const cards = known ? await lookupGuests(ctx, thread.phone) : []
  const guest = cards.find((c) => c.id === known?.id) ?? null
  const { closingHour } = await getBranch(ctx)
  const today = businessDay(ctx.now, closingHour)
  const rows = await ctx.tx
    .selectFrom('inbox.booking')
    .select(['id', 'at', 'partySize', 'name', 'status', 'allergies'])
    .where('branchId', '=', ctx.branch)
    .where((eb) => eb.or([eb('phone', '=', thread.phone), ...(known ? [eb('guestId', '=', known.id)] : [])]))
    .orderBy('at', 'desc')
    .limit(30)
    .execute()
  const bookings: BookingBrief[] = rows.reverse().map((r) => {
    const at = new Date(r.at)
    return {
      reservationId: r.id,
      at: at.toISOString(),
      businessDay: businessDay(at, closingHour),
      partySize: r.partySize,
      name: r.name,
      status: r.status,
      // Health information, shown to the same people as the caller's own.
      allergies: ctx.can('guests.health') ? (r.allergies as BookingBrief['allergies']) : [],
    }
  })
  const visits = known
    ? await ctx.tx
        .selectFrom('inbox.visit')
        .select(['at', 'items'])
        .where('guestId', '=', known.id)
        .orderBy('at', 'desc')
        .limit(3)
        .execute()
    : []
  return {
    threadId: thread.id,
    phone: thread.phone,
    name: guest?.name ?? known?.name ?? thread.name ?? bookings.at(-1)?.name ?? null,
    guest,
    seesAllergies: ctx.can('guests.health'),
    today: bookings.filter((b) => b.businessDay === today && b.status !== 'cancelled'),
    next: bookings.filter((b) => b.businessDay > today && b.status === 'booked').slice(0, 3),
    past: visits.map((v) => ({ at: new Date(v.at).toISOString(), items: v.items as VisitBrief['items'] })),
  }
}
