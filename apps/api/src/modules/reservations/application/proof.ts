import type { Ctx } from '../../../platform/context.ts'

/** When a booking last arrived from a real booking site, if one has. */
export async function lastSiteBooking(ctx: Ctx): Promise<string | null> {
  const row = await ctx.tx
    .selectFrom('reservations.reservation')
    .innerJoin('reservations.channel', 'reservations.channel.id', 'reservations.reservation.channelId')
    .select('reservations.reservation.createdAt')
    .where('reservations.reservation.branchId', '=', ctx.branch)
    .where('reservations.channel.kind', '!=', 'practice')
    .orderBy('reservations.reservation.createdAt', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row?.createdAt ?? null
}
