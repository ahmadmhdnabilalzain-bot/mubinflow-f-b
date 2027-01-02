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

/** The financial year a day falls in: twelve months ending with the named one. */
export function financialYear(date: string, endMonth: number): Range {
  const year = Number(date.slice(0, 4)) + (Number(date.slice(5, 7)) > endMonth ? 1 : 0)
  const last = monthRange(`${year}-${String(endMonth).padStart(2, '0')}`)
  return { from: `${addMonths(monthOf(last.from), -11)}-01`, to: last.to }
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
  const earlier = monthRange(addMonths(month, -2))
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
    {
      period: 'last_month' as const,
      from: before.from,
      to: before.to,
      previousFrom: earlier.from,
      previousTo: earlier.to,
    },
  ]
}

/**
 * A stretch of days as the whole months inside it, which are kept as totals, and the days before and after them, which
 * are added up from the lines. Without a start or an end the stretch is open on that side.
 */
export function splitByMonth(range: { from?: string | undefined; to?: string | undefined }): {
  /** First days of the first and last whole month. Null is open. Nothing when no month is whole. */
  months: { from: string | null; to: string | null } | null
  edges: Range[]
} {
  const { from, to } = range
  if (from && to && from > to) return { months: null, edges: [] }
  const first = !from ? null : from.endsWith('-01') ? from : `${addMonths(monthOf(from), 1)}-01`
  const last = !to
    ? null
    : to === monthRange(monthOf(to)).to
      ? `${monthOf(to)}-01`
      : `${addMonths(monthOf(to), -1)}-01`
  if (first && last && first > last)
    return { months: null, edges: [{ from: from as string, to: to as string }] }
  const edges: Range[] = []
  if (from && from !== first) edges.push({ from, to: monthRange(monthOf(from)).to })
  if (to && monthRange(monthOf(to)).to !== to) edges.push({ from: `${monthOf(to)}-01`, to })
  return { months: { from: first, to: last }, edges }
}
