import type { EventPayload } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { stableId } from '../infrastructure/stable.ts'
import { resolveGuest } from './profiles.ts'

/** Who is in the house, told by ordering. Events can arrive in any order and more than once. */
export async function seenOnOrder(
  ctx: Ctx,
  order: { orderId: string; guestId: string | null; tableIds: string[] },
  news: { at: string; left: boolean },
): Promise<void> {
  const guestId = order.guestId ? ((await resolveGuest(ctx, order.guestId))?.id ?? null) : null
  const values = {
    guestId,
    tableIds: order.tableIds,
    since: news.at,
    leftAt: news.left ? news.at : null,
  }
  await ctx.tx
    .insertInto('guests.presence')
    .values({
      id: stableId('guests.presence', ctx.companyId, order.orderId),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId: order.orderId,
      ...values,
    })
    .onConflict((c) =>
      c.columns(['companyId', 'orderId']).doUpdateSet((eb) => ({
        guestId: eb.fn.coalesce('excluded.guestId', 'guests.presence.guestId'),
        tableIds: eb.ref('excluded.tableIds'),
        since: eb.fn('least', ['guests.presence.since', 'excluded.since']),
        leftAt: eb.fn.coalesce('guests.presence.leftAt', 'excluded.leftAt'),
      })),
    )
    .execute()
  await ctx.live('guests', { id: guestId ?? undefined })
}

/** Who is expected, told by reservations. The newest news wins. */
export async function heardOfReservation(
  ctx: Ctx,
  reservation: EventPayload<'reservations.booked'>,
  status: 'booked' | 'arrived' | 'cancelled' | 'no_show',
  heardAt: string,
): Promise<void> {
  const guestId = reservation.guestId ? ((await resolveGuest(ctx, reservation.guestId))?.id ?? null) : null
  const values = { guestId, at: reservation.at, partySize: reservation.partySize, status, heardAt }
  await ctx.tx
    .insertInto('guests.expected')
    .values({
      id: stableId('guests.expected', ctx.companyId, reservation.reservationId),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      reservationId: reservation.reservationId,
      ...values,
    })
    .onConflict((c) =>
      c
        .columns(['companyId', 'reservationId'])
        .doUpdateSet(values)
        .where('guests.expected.heardAt', '<=', heardAt),
    )
    .execute()
  await ctx.live('guests', {})
}
