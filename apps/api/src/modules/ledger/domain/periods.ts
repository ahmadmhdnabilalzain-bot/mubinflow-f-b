import { addDays, daysBetween } from '@mubinflow/core'

export interface Range {
  from: string
  to: string
}

export const monthOf = (date: string) => date.slice(0, 7)

export function monthRange(month: string): Range {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return { from: `${month}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) }
}

export function addMonths(month: string, count: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m - 1 + count, 1)).toISOString().slice(0, 7)
}

/** Days both ranges have in common. */
export function overlapDays(a: Range, b: Range): number {
  // biome-ignore lint/complexity/useMathMinMax: these are ISO dates (text), which Math cannot compare
  const from = a.from > b.from ? a.from : b.from
  // biome-ignore lint/complexity/useMathMinMax: these are ISO dates (text), which Math cannot compare
  const to = a.to < b.to ? a.to : b.to
  return to < from ? 0 : daysBetween(from, to) + 1
}

export const daysIn = (range: Range) => daysBetween(range.from, range.to) + 1

/** The share of a cost covering a whole term that belongs to the asked days. */
export function shareOf(amountFils: number, term: Range, asked: Range): number {
  return Math.round((amountFils * overlapDays(term, asked)) / daysIn(term))
}

/** Today, this week from Monday and this month, each with the same stretch one step earlier. */
export function profitPeriods(today: string) {
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
  const monday = addDays(today, -weekday)
  const month = monthOf(today)
  const before = monthRange(addMonths(month, -1))
  const sameDay = `${before.from.slice(0, 8)}${today.slice(8)}`
  return [
    {
      period: 'today' as const,
      from: today,
      to: today,
      previousFrom: addDays(today, -7),
      previousTo: addDays(today, -7),
    },
    {
      period: 'week' as const,
      from: monday,
      to: today,
      previousFrom: addDays(monday, -7),
      previousTo: addDays(today, -7),
    },
    {
      period: 'month' as const,
      from: `${month}-01`,
      to: today,
      previousFrom: before.from,
      previousTo: sameDay < before.to ? sameDay : before.to,
    },
  ]
}
