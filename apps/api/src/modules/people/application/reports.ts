import type { Job, Performance } from '@mubinflow/contracts'
import { roundDiv } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { followsCloud } from '../../../platform/responsibility.ts'
import { workOfDay } from '../domain/attendance.ts'
import { rateOn, wageOf } from '../domain/pay.ts'
import { shiftCost } from '../domain/rota.ts'
import { datesBetween } from '../domain/time.ts'
import { allStaff, punches } from './common.ts'
import { payrollSettings } from './settings.ts'

/** Sales per person against the hours they worked, and what each day's work cost against its sales. */
export async function performance(ctx: Ctx, range: { from: string; to: string }): Promise<Performance> {
  const days = range.to < range.from ? [] : datesBetween(range.from, range.to)
  if (days.length === 0 || days.length > 92) throw invalid('range_too_long', 'Choose at most three months')
  const staff = await allStaff(ctx)
  const recorded = (await punches(ctx, range)).filter((p) => !p.voided)
  const groups = new Map<string, typeof recorded>()
  for (const p of recorded) {
    const key = `${p.staffId}/${p.day}`
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  // A day counts for the branch it started in, even when it ended in another.
  const work = [...groups.values()]
    .filter((list) => list[0]?.branchId === ctx.branch)
    .map((list) => {
      const { staffId, day } = list[0] as (typeof list)[number]
      return { staffId, day, minutes: workOfDay(day, list).workedMinutes }
    })
  const sales = await ctx.tx
    .selectFrom('people.sale')
    .select(['userId', 'businessDay', 'netFils', 'sourceId', 'invoiceId'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', range.from)
    .where('businessDay', '<=', range.to)
    .execute()
  // Pay is not copied to venue servers, so there the cost is not shown.
  const known = !(await followsCloud(ctx.services, ctx.tx))
  const pay = await ctx.tx.selectFrom('people.pay').selectAll().orderBy('fromDate').orderBy('id').execute()
  const sum = (rows: { netFils: number }[]) => rows.reduce((total, r) => total + r.netFils, 0)
  return {
    staff: staff.flatMap((s) => {
      const minutes = work.filter((w) => w.staffId === s.id).reduce((total, w) => total + w.minutes, 0)
      const mine = s.userId ? sales.filter((x) => x.userId === s.userId) : []
      if (minutes === 0 && mine.length === 0) return []
      const salesFils = sum(mine)
      return [
        {
          staffId: s.id,
          name: s.name,
          nameAr: s.nameAr,
          job: s.job as Job,
          workedMinutes: minutes,
          salesFils,
          invoices: mine.filter((x) => x.sourceId === x.invoiceId).length,
          perHourFils: minutes > 0 ? Number(roundDiv(BigInt(salesFils) * 60n, BigInt(minutes))) : 0,
        },
      ]
    }),
    days: days.map((date) => {
      const salesFils = sum(sales.filter((s) => s.businessDay === date))
      const labourFils = work
        .filter((w) => w.day === date)
        .reduce((total, w) => {
          const person = staff.find((s) => s.id === w.staffId)
          const rate = rateOn(
            pay.filter((p) => p.staffId === w.staffId),
            date,
          )
          return person && rate ? total + shiftCost(wageOf(rate), person.weeklyHours, w.minutes) : total
        }, 0)
      return {
        date,
        salesFils,
        labourFils: known ? labourFils : null,
        labourBp:
          known && salesFils > 0 ? Number(roundDiv(BigInt(labourFils) * 10_000n, BigInt(salesFils))) : null,
      }
    }),
    labourTargetBp: (await payrollSettings(ctx)).labourTargetBp,
  }
}
