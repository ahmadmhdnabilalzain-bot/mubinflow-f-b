import { addDays } from '@mubinflow/core'

/** Months counted from January 2000. */
const monthsOf = (day: string) => (Number(day.slice(0, 4)) - 2000) * 12 + Number(day.slice(5, 7)) - 1
const monthStart = (months: number) => new Date(Date.UTC(2000, months, 1)).toISOString().slice(0, 10)

/**
 * The tax periods that have ended and may still need a return. After a filed period they follow it, as long as
 * that one was. With none filed it is the last calendar quarter: the certificate may say otherwise, and filing once
 * puts the reminders right.
 */
export function filingPeriods(
  filed: { periodFrom: string; periodTo: string } | null,
  today: string,
): { from: string; to: string }[] {
  if (!filed) {
    const start = Math.floor(monthsOf(today) / 3) * 3 - 3
    return [{ from: monthStart(start), to: addDays(monthStart(start + 3), -1) }]
  }
  const length = Math.max(1, monthsOf(filed.periodTo) - monthsOf(filed.periodFrom) + 1)
  const periods: { from: string; to: string }[] = []
  let from = addDays(filed.periodTo, 1)
  // At most the last year: older ones are no longer news.
  while (periods.length < 24) {
    const to = addDays(monthStart(monthsOf(from) + length), -1)
    if (to >= today) break
    periods.push({ from, to })
    from = addDays(to, 1)
  }
  return periods.slice(-12)
}
