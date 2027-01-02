/**
 * This month's tips and service charge as a person on the team sees them: how they are split, what has been
 * collected and what their own part is so far. Worked out with the same rule payroll uses. Nobody else's part
 * is shown.
 */
import type { MyTips } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { listBranches } from '../../identity/index.ts'
import { employedDays } from '../domain/pay.ts'
import { sharePool } from '../domain/share.ts'
import { monthEnd, monthStart } from '../domain/time.ts'
import { allStaff, myStaff } from './common.ts'
import { branchPool, monthFacts } from './payroll.ts'
import { payrollSettings } from './settings.ts'

export async function myTips(ctx: Ctx): Promise<MyTips> {
  const me = await myStaff(ctx)
  const month = localDate(ctx.now).slice(0, 7)
  const settings = await payrollSettings(ctx)
  const how = {
    month,
    shareBy: settings.shareBy,
    serviceShareBp: settings.serviceChargeShareBp,
    tipsInPayroll: settings.tipsThroughPayroll,
  }
  if (!me) return { ...how, branches: [] }
  const staff = (await allStaff(ctx)).filter((s) => employedDays(month, s).length > 0)
  const { work } = await monthFacts(ctx, month, settings)
  const sales = await ctx.tx
    .selectFrom('people.sale')
    .select(['branchId', 'serviceChargeFils', 'tipFils'])
    .where('businessDay', '>=', monthStart(month))
    .where('businessDay', '<=', monthEnd(month))
    .where('branchId', 'in', me.branchIds)
    .execute()
  const mine = (await listBranches(ctx)).filter((b) => me.branchIds.includes(b.id))
  return {
    ...how,
    branches: mine.map((branch) => {
      const pool = branchPool(
        sales.filter((s) => s.branchId === branch.id),
        branch.id,
        month,
        staff,
        work,
        settings,
      )
      const part = (fils: number) => sharePool(fils, pool.sharers, settings.shareBy)?.get(me.id) ?? 0
      const sharing = pool.sharers.filter((s) => s.points > 0 && s.minutes > 0)
      const own = pool.sharers.find((s) => s.staffId === me.id)
      return {
        branchId: branch.id,
        name: branch.name,
        nameAr: branch.nameAr,
        tipsFils: pool.collected.tips,
        serviceChargeFils: pool.collected.serviceCharge,
        serviceShareFils: pool.charge,
        people: sharing.length,
        totalMinutes: sharing.reduce((sum, s) => sum + s.minutes, 0),
        myMinutes: own?.minutes ?? 0,
        myPoints: own?.points ?? 0,
        myTipsFils: part(pool.tipPool),
        myServiceFils: part(pool.charge),
      }
    }),
  }
}
