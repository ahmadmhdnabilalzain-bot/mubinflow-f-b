import type { PrepPlan } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { suggestedShifts } from '../../people/index.ts'
import { jobNeeds, stockList } from '../../stock/index.ts'
import { branchesFor } from './access.ts'
import { expectedDays } from './demand.ts'
import { tradingDay } from './signals.ts'

async function staffFor(ctx: Ctx, date: string): Promise<PrepPlan['staff']> {
  if (!ctx.can('people.plan_rota')) return null
  const suggestion = await suggestedShifts(ctx, { week: date })
  const alike = Map.groupBy(
    suggestion.shifts.filter((s) => s.day === date),
    (s) => `${s.job}|${s.from}|${s.to}`,
  )
  return {
    peakGuests: suggestion.days.find((d) => d.date === date)?.peakGuests ?? 0,
    missing: [...alike.values()].map((same) => {
      const first = same[0] as (typeof same)[number]
      return { job: first.job, from: first.from, to: first.to, count: same.length }
    }),
  }
}

/** Turns the expected dishes of a day into what must be made or fetched, and who is still missing. */
export async function prep(ctx: Ctx, query: { branchId?: string; date?: string }): Promise<PrepPlan> {
  const branch = (await branchesFor(ctx, 'insights.view', query.branchId))[0] as {
    id: string
    closingHour: number
  }
  const here = ctx.inBranch(branch.id)
  const date = query.date ?? addDays(await tradingDay(ctx, branch.id), 1)
  const { days } = await expectedDays(ctx, branch, [date])
  const day = days[0] as (typeof days)[number]
  const wanted = new Map<string, number>()
  for (const [id, parts] of day.dishes)
    wanted.set(
      id,
      parts.reduce((a, b) => a + b, 0),
    )
  for (const e of day.events) wanted.set(e.menuItemId, (wanted.get(e.menuItemId) ?? 0) + e.qty)
  const dishes = [...wanted].filter(([, qty]) => qty > 0).map(([menuItemId, qty]) => ({ menuItemId, qty }))
  const needs = await jobNeeds(here, dishes)
  const shelves = new Map(
    (
      await stockList(
        here,
        needs.lines.map((l) => l.ingredientId),
      )
    ).map((row) => [row.id, row]),
  )
  const lines = needs.lines.map((line) => {
    const row = shelves.get(line.ingredientId)
    const haveQty = Math.max(0, (row?.onHandQty ?? 0) - (row?.blockedQty ?? 0))
    return {
      ingredientId: line.ingredientId,
      name: line.name,
      nameAr: line.nameAr,
      baseUnit: line.baseUnit as PrepPlan['lines'][number]['baseUnit'],
      prepared: row?.kind === 'prepared',
      needQty: line.qty,
      haveQty,
      shortQty: Math.max(0, line.qty - haveQty),
    }
  })
  const items = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  return {
    date,
    enough: day.basedOn.length > 0 || day.events.length > 0,
    bookedGuests: day.bookedGuests,
    usualGuests: day.usualGuests,
    // What runs short comes first: it is what somebody must act on.
    lines: lines.sort(
      (a, b) => Number(b.shortQty > 0) - Number(a.shortQty > 0) || a.name.localeCompare(b.name),
    ),
    withoutRecipe: needs.withoutRecipe.flatMap((id) => {
      const item = items.get(id)
      return item ? [{ name: item.name, nameAr: item.nameAr }] : []
    }),
    staff: await staffFor(here, date),
  }
}
