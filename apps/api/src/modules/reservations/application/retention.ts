import type { Ctx } from '../../../platform/context.ts'
import { cutoff, privacySettings } from '../../../platform/privacy.ts'

/**
 * Takes the person out of bookings older than the company keeps them: the counts of parties stay, who they were
 * does not. Runs where the branch's bookings are looked after.
 */
export async function forgetOldBookings(ctx: Ctx): Promise<void> {
  const { bookingMonths } = await privacySettings(ctx)
  if (!bookingMonths) return
  const result = await ctx.tx
    .updateTable('reservations.reservation')
    .set({ name: '—', phone: null, notes: null, allergies: [] })
    .where('branchId', '=', ctx.branch)
    .where('startsAt', '<', cutoff(ctx.now, bookingMonths).toISOString())
    .where('name', '<>', '—')
    .executeTakeFirst()
  const count = Number(result.numUpdatedRows)
  if (count) await ctx.audit('privacy.bookings_forgotten', { details: { count } })
}
