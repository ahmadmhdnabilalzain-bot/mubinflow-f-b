import type { CompareWith } from '@mubinflow/contracts'
import { addDays, daysBetween } from '@mubinflow/core'
import { RAMADAN_AND_EID, type Season } from '@mubinflow/uae-rules'

export interface Range {
  from: string
  to: string
}

/** Same date a month earlier, or the month's last day when it is shorter: 31 March gives 28 February. */
export function monthBefore(date: string): string {
  const [y = 0, m = 0, d = 0] = date.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m - 1, 0)).getUTCDate()
  const prior = new Date(Date.UTC(y, m - 2, Math.min(d, lastDay)))
  return prior.toISOString().slice(0, 10)
}

/** The Ramadan that had started by the given day, and the one before it. */
function ramadansAt(date: string, seasons: readonly Season[]): [Season, Season] | null {
  const started = seasons.filter((s) => s.validFrom <= date)
  const [before, latest] = started.slice(-2)
  return before && latest ? [latest, before] : null
}

/**
 * The period a report is set beside. Week and year keep the weekdays together (7 and 364 days). Ramadan moves about
 * eleven days earlier each year, so "the Ramadan before" shifts by the distance between the two first days.
 * Null when there is nothing to compare with.
 */
export interface HolidayDate {
  date: string
  name: string
}

/**
 * How far back the same holiday lay last year: from the first day of the first holiday in the period to the first day
 * of the holiday of that name before. Null when the period holds no holiday, or last year's is not known.
 */
export function holidayDistance(range: Range, holidays: readonly HolidayDate[]): number | null {
  const sorted = [...holidays].sort((a, b) => a.date.localeCompare(b.date))
  const inside = sorted.find((h) => h.date >= range.from && h.date <= range.to)
  if (!inside) return null
  const firstOfYear = (year: string) =>
    sorted.find((h) => h.name === inside.name && h.date.startsWith(year))?.date
  const now = firstOfYear(inside.date.slice(0, 4))
  const before = firstOfYear(String(Number(inside.date.slice(0, 4)) - 1))
  return now && before ? daysBetween(before, now) : null
}

export function previousRange(
  range: Range,
  compare: CompareWith,
  seasons: readonly Season[] = RAMADAN_AND_EID,
  holidays: readonly HolidayDate[] = [],
): Range | null {
  const shift = (days: number): Range => ({ from: addDays(range.from, -days), to: addDays(range.to, -days) })
  switch (compare) {
    case 'none':
      return null
    case 'week':
      return shift(7)
    case 'month':
      return { from: monthBefore(range.from), to: monthBefore(range.to) }
    case 'year':
      return shift(364)
    case 'ramadan': {
      const pair = ramadansAt(range.to, seasons)
      return pair ? shift(daysBetween(pair[1].validFrom, pair[0].validFrom)) : null
    }
    case 'holiday': {
      const distance = holidayDistance(range, holidays)
      return distance === null ? null : shift(distance)
    }
  }
}

export const inRamadan = (date: string, seasons: readonly Season[] = RAMADAN_AND_EID): boolean =>
  seasons.some((s) => date >= s.validFrom && date <= s.validTo)
