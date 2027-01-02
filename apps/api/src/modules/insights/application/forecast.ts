import type { SalesForecast } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { holidayYear } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { averageMiss, type DayHistory, estimate } from '../domain/forecast.ts'
import { branchesFor } from './access.ts'
import { tradingDay } from './signals.ts'
import { within } from './totals.ts'

const holidaysAround = (day: string): Set<string> => {
  const year = Number(day.slice(0, 4))
  return new Set([year - 1, year, year + 1].flatMap((y) => holidayYear(y)?.days.map((d) => d.date) ?? []))
}

export async function forecast(ctx: Ctx, branchId?: string): Promise<SalesForecast> {
  const allowed = await branchesFor(ctx, 'insights.view', branchId)
  const today = await tradingDay(ctx, allowed[0]?.id as string)
  const branchIds = allowed.map((b) => b.id)
  // Enough for eight weeks back of Ramadan days too, which lie a year apart.
  const scope = { from: addDays(today, -400), to: addDays(today, -1), branchIds }
  const { rows } = await sql<{ day: string; hour: number; net: string }>`
    select s.business_day as day, s.hour, sum(s.net_fils) as net from insights.sale s
    where ${within(scope, 's')} group by 1, 2`.execute(ctx.tx)
  const history = new Map<string, DayHistory & { hours: Map<number, number> }>()
  for (const row of rows) {
    const day = history.get(row.day) ?? { date: row.day, salesFils: 0, hours: new Map<number, number>() }
    day.salesFils += Number(row.net)
    day.hours.set(row.hour, Number(row.net))
    history.set(row.day, day)
  }
  const holidays = holidaysAround(today)
  const days = Array.from({ length: 7 }, (_, i) => estimate(addDays(today, i), history, holidays))
  // What would have been said on each of the last seven days, from what was known before it.
  const lastWeek = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 7)
    const known = new Map([...history].filter(([d]) => d < date))
    return {
      date,
      expectedFils: estimate(date, known, holidays).salesFils,
      actualFils: history.get(date)?.salesFils ?? 0,
    }
  })
  return { days, lastWeek, missBp: averageMiss(lastWeek) }
}
