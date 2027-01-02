import type { SubstituteDay, SubstituteDayInput } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { workOfDay } from '../domain/attendance.ts'
import { weekday } from '../domain/time.ts'
import type { StaffRow } from '../infrastructure/mappers.ts'
import { calendar, punches, refuseOwn, requireStaff, staffFor } from './common.ts'
import { payrollSettings } from './settings.ts'

/** Rest days and holidays of the last year that were worked and are repaid with a day off, not with money. */
export async function substituteDaysOf(ctx: Ctx, staff: readonly StaffRow[]): Promise<SubstituteDay[]> {
  const { restDayRule, holidayRule } = await payrollSettings(ctx)
  if (restDayRule !== 'day_off' && holidayRule !== 'day_off') return []
  const to = localDate(ctx.now)
  const from = addDays(to, -364)
  const cal = await calendar(ctx, from, to)
  const recorded = (await punches(ctx, { from, to })).filter((p) => !p.voided)
  const given = await ctx.tx
    .selectFrom('people.substituteDay')
    .select(['staffId', 'workedOn', 'givenOn'])
    .execute()
  const out: SubstituteDay[] = []
  for (const person of staff) {
    const mine = Map.groupBy(
      recorded.filter((p) => p.staffId === person.id),
      (p) => p.day,
    )
    for (const [day, list] of mine) {
      if (workOfDay(day, list).workedMinutes === 0) continue
      // A holiday on the rest day counts as the holiday, once.
      const reason = cal.holidays.has(day) ? 'holiday' : weekday(day) === person.restDay ? 'rest_day' : null
      if (!reason || (reason === 'holiday' ? holidayRule : restDayRule) !== 'day_off') continue
      out.push({
        staffId: person.id,
        name: person.name,
        nameAr: person.nameAr,
        workedOn: day,
        reason,
        givenOn: given.find((g) => g.staffId === person.id && g.workedOn === day)?.givenOn ?? null,
      })
    }
  }
  return out.sort((a, b) => a.workedOn.localeCompare(b.workedOn) || a.name.localeCompare(b.name))
}

export const substituteDays = async (ctx: Ctx) =>
  substituteDaysOf(ctx, await staffFor(ctx, 'people.approve_leave'))

export async function giveSubstituteDay(ctx: Ctx, input: SubstituteDayInput) {
  const staff = await requireStaff(ctx, input.staffId, 'people.approve_leave')
  refuseOwn(ctx, staff)
  if (input.givenOn <= input.workedOn)
    throw invalid('substitute_before', 'The day off comes after the day worked')
  const owed = await substituteDaysOf(ctx, [staff])
  const day = owed.find((d) => d.workedOn === input.workedOn)
  if (!day || day.givenOn) throw invalid('substitute_not_owed', 'No day off is owed for this day')
  // One for each day worked, whichever server records it.
  const { rows } = await sql<{ id: string }>`select platform.stable_id(${ctx.companyId}::text,
    'people.substitute_day', ${staff.id}::text, ${input.workedOn}::text) as id`.execute(ctx.tx)
  await ctx.tx
    .insertInto('people.substituteDay')
    .values({
      id: (rows[0] as { id: string }).id,
      companyId: ctx.companyId,
      ...input,
      recordedBy: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .onConflict((c) => c.doNothing())
    .execute()
  await ctx.audit('people.substitute_day_given', {
    entity: 'staff',
    entityId: staff.id,
    details: { name: staff.name, workedOn: input.workedOn, givenOn: input.givenOn },
  })
  await ctx.live('people.leave', { branchId: null })
  return { ok: true as const }
}
