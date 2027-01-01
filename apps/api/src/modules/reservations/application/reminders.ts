import { BookingRules } from '@mubinflow/contracts'
import { Ctx } from '../../../platform/context.ts'
import { toEvent } from '../infrastructure/mapping.ts'

const HOUR = 3_600_000

/** Announces reminders whose time has come, for every branch of the company. */
export async function sendDueReminders(ctx: Ctx): Promise<void> {
  const now = ctx.now.getTime()
  const rules = await ctx.tx.selectFrom('reservations.rules').select(['branchId', 'rules']).execute()
  const coming = await ctx.tx
    .selectFrom('reservations.reservation')
    .selectAll()
    .where('status', '=', 'booked')
    .where('startsAt', '>', ctx.now.toISOString())
    .where('startsAt', '<=', new Date(now + 168 * HOUR).toISOString())
    .forUpdate()
    .skipLocked()
    .execute()
  for (const row of coming) {
    const own = BookingRules.parse(rules.find((r) => r.branchId === row.branchId)?.rules ?? {})
    const due = own.reminderHours.filter(
      (h) => Date.parse(row.startsAt) - h * HOUR <= now && !row.remindedHours.includes(h),
    )
    if (due.length === 0) continue
    await ctx.tx
      .updateTable('reservations.reservation')
      .set({ remindedHours: [...row.remindedHours, ...due] })
      .where('id', '=', row.id)
      .execute()
    const inBranch = new Ctx({
      tx: ctx.tx,
      companyId: ctx.companyId,
      branchId: row.branchId,
      actor: ctx.actor,
      now: ctx.now,
      services: ctx.services,
    })
    await inBranch.emit('reservations.reminder_due', toEvent(row))
  }
}
