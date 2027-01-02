import { labourRules } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { rateOn, wageOf } from '../domain/pay.ts'
import { type AtWork, type WagesTonight, wagesTonight } from '../domain/tonight.ts'
import { attendanceRows } from './attendance.ts'
import { allStaff, punches } from './common.ts'
import { rates } from './payroll.ts'

/**
 * What those clocked in at this branch today cost, from the clock and their pay. Null when nobody with a known wage has
 * clocked in. For whoever may see profit: the caller checks that.
 */
export async function branchWagesTonight(
  ctx: Ctx,
  day: string,
  close: Date | null,
): Promise<WagesTonight | null> {
  const here = new Set(
    (await punches(ctx, { from: day, to: day, branchId: ctx.branch })).map((p) => p.staffId),
  )
  const staff = (await allStaff(ctx)).filter((s) => here.has(s.id))
  if (staff.length === 0) return null
  const pay = await rates(ctx)
  const rows = await attendanceRows(ctx, staff, day, day, ctx.branch, 0)
  const people = rows.flatMap((row): AtWork[] => {
    const person = staff.find((s) => s.id === row.staffId)
    const rate = rateOn(
      pay.filter((p) => p.staffId === row.staffId),
      day,
    )
    if (!person || !rate || row.workedMinutes === 0) return []
    return [
      {
        job: person.job,
        wageFils: wageOf(rate),
        basicFils: rate.basicFils,
        dailyMinutes: person.dailyHours * 60,
        workedMinutes: row.workedMinutes,
        working: row.status === 'working',
      },
    ]
  })
  return people.length ? wagesTonight(people, ctx.now, close, labourRules(day)) : null
}
