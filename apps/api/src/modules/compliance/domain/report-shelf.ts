/** When the period of a report is over and by which day it is due. */
import { CORPORATE_TAX_RETURN } from '@mubinflow/uae-rules'

const iso = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10)
const parts = (date: string) => date.split('-').map(Number) as [number, number, number]

/** The month before the day given, as 2026-12, and the given day of the month after it. */
export function monthDue(today: string, byDay: number | null) {
  const [year, month] = parts(today)
  return {
    period: iso(year, month - 1, 1).slice(0, 7),
    dueOn: byDay === null ? null : iso(year, month, byDay),
  }
}

/** The last financial year that has ended, and the day its corporate tax return is due. */
export function yearDue(today: string, yearEndMonth: number) {
  const [year] = parts(today)
  const endOf = (y: number) => iso(y, yearEndMonth + 1, 0)
  const ended = endOf(year) < today ? endOf(year) : endOf(year - 1)
  const [y, m] = parts(ended)
  return { period: ended, dueOn: iso(y, m + CORPORATE_TAX_RETURN.dueMonths + 1, 0) }
}
