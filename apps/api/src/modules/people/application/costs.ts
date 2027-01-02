/**
 * What the team will cost in the year ahead. The dates come from the staff files, the prices are the company's own, and
 * end of service is worked out by the same rule that settles a leaver.
 */
import { type Job, StaffCostPrices, type StaffCosts } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { labourRules } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { costsAhead, monthsAhead } from '../domain/costs.ts'
import { gratuity } from '../domain/gratuity.ts'
import { rateOn, unpaidDaysUntil, wageOf } from '../domain/pay.ts'
import { approvedLeave, requireEverywhere, staffFor } from './common.ts'
import { rates } from './payroll.ts'

const PRICES = 'people.cost_prices'

export const costPrices = (ctx: Ctx): Promise<StaffCostPrices> =>
  ctx.setting(PRICES, StaffCostPrices, StaffCostPrices.parse({}))

export async function saveCostPrices(ctx: Ctx, input: StaffCostPrices) {
  requireEverywhere(ctx, 'people.manage_pay')
  await ctx.saveSetting(PRICES, input, null)
  await ctx.audit('people.cost_prices', { details: { ...input } })
  await ctx.live('people', { branchId: null })
  return { ok: true as const }
}

export async function staffCosts(ctx: Ctx): Promise<StaffCosts> {
  const today = localDate(ctx.now)
  const months = monthsAhead(today)
  const prices = await costPrices(ctx)
  const staff = (await staffFor(ctx, 'people.view_pay')).filter((s) => !s.endDate || s.endDate >= today)
  const documents = await ctx.tx
    .selectFrom('people.document')
    .select(['staffId', 'kind', 'expiresOn'])
    .where('removedAt', 'is', null)
    .execute()
  const pay = await rates(ctx)
  const leave = await approvedLeave(ctx)
  const rules = labourRules(today)
  const noPay: StaffCosts['noPay'] = []
  const people = staff.map((s) => {
    const own = pay.filter((p) => p.staffId === s.id)
    const rate = rateOn(own, today) ?? own.at(-1)
    if (!rate) noPay.push({ id: s.id, name: s.name, nameAr: s.nameAr })
    const unpaidDays = rate
      ? unpaidDaysUntil({ staff: s, leave: leave.filter((l) => l.staffId === s.id), rules }, today)
      : 0
    const items = costsAhead(
      {
        startDate: s.startDate,
        endDate: s.endDate,
        documents: documents.filter((d) => d.staffId === s.id),
        endOfService: rate
          ? (on) =>
              gratuity({
                start: s.startDate,
                lastDay: on,
                basicFils: rate.basicFils,
                wageFils: wageOf(rate),
                unpaidDays,
                partTime: s.contractType === 'part_time',
                weeklyHours: s.weeklyHours,
                rules,
              }).provisionFils
          : null,
      },
      prices,
      today,
      months,
    )
    return { staff: { id: s.id, name: s.name, nameAr: s.nameAr, job: s.job as Job }, items }
  })
  await ctx.audit('people.costs_opened')
  return { months, prices, people, noPay }
}
