import { BookingRules } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { dueReminders, LONGEST_REMINDER_HOURS } from '../domain/availability.ts'
import { toEvent } from '../infrastructure/mapping.ts'

const HOUR = 3_600_000

/** Announces reminders whose time has come, for every branch of the company. */
export async function sendDueReminders(ctx: Ctx): Promise<void> {
  const now = ctx.now.getTime()
  const rules = await ctx.tx.selectFrom('reservations.rules').select(['branchId', 'rules']).execute()
  const hoursOf = new Map(rules.map((r) => [r.branchId, BookingRules.parse(r.rules).reminderHours]))
  const standard = BookingRules.parse({}).reminderHours
  const coming = await ctx.tx
    .selectFrom('reservations.reservation')
    .selectAll()
    .where('status', '=', 'booked')
    .where('confirmBy', 'is', null)
    .where('startsAt', '>', ctx.now.toISOString())
    .where('startsAt', '<=', new Date(now + LONGEST_REMINDER_HOURS * HOUR).toISOString())
    .execute()
  for (const row of coming) {
    const due = dueReminders(
      hoursOf.get(row.branchId) ?? standard,
      Date.parse(row.startsAt),
      Date.parse(row.timeGivenAt),
      now,
    )
    if (due.length === 0) continue
    const sent = await ctx.tx
      .insertInto('reservations.reminder')
      .values(
        due.map((hoursBefore) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          reservationId: row.id,
          startsAt: row.startsAt,
          hoursBefore,
        })),
      )
      .onConflict((c) => c.columns(['companyId', 'reservationId', 'startsAt', 'hoursBefore']).doNothing())
      .returning('id')
      .execute()
    if (sent.length > 0) await ctx.inBranch(row.branchId).emit('reservations.reminder_due', toEvent(row))
  }
}
