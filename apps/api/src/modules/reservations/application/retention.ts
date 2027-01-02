import type { Ctx } from '../../../platform/context.ts'
import { AFTER_VISIT_DAYS, cutoff, daysAgo, privacySettings } from '../../../platform/privacy.ts'
import { WITHOUT_THE_PERSON } from './forgotten.ts'

/**
 * Takes the person out of bookings older than the company keeps them: the counts of parties stay, who they were
 * does not. Runs where the branch's bookings are looked after.
 */
export async function forgetOldBookings(ctx: Ctx): Promise<void> {
  // Only a guest who booked online has agreed that their allergies are kept. Others are forgotten after the visit.
  await ctx.tx
    .updateTable('reservations.reservation')
    .set({ allergies: [], needs: [] })
    .where('branchId', '=', ctx.branch)
    .where('source', '<>', 'web')
    .where('startsAt', '<', daysAgo(ctx.now, AFTER_VISIT_DAYS).toISOString())
    .where((eb) =>
      eb.or([eb(eb.fn('cardinality', ['allergies']), '>', 0), eb(eb.fn('cardinality', ['needs']), '>', 0)]),
    )
    .execute()
  const { bookingMonths } = await privacySettings(ctx)
  if (!bookingMonths) return
  const result = await ctx.tx
    .updateTable('reservations.reservation')
    .set(WITHOUT_THE_PERSON)
    .where('branchId', '=', ctx.branch)
    .where('startsAt', '<', cutoff(ctx.now, bookingMonths).toISOString())
    .where('name', '<>', '—')
    .executeTakeFirst()
  const count = Number(result.numUpdatedRows)
  if (count) await ctx.audit('privacy.bookings_forgotten', { details: { count } })
}
