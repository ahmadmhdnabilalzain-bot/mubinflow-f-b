import { addDays } from '@mubinflow/core'

/** How long before a month ends the next one can be paid. */
export const RENEW_DAYS = 7

/** One month from a day, both ends included. */
export const periodOf = (
  start: string,
  monthsAfter: (day: string, months: number) => string | null,
): { start: string; end: string } => ({ start, end: addDays(monthsAfter(start, 1) as string, -1) })

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

export const renewable = (periodEnd: string, today: string): boolean =>
  daysBetween(today, periodEnd) <= RENEW_DAYS

/** The later of two days. Days written as YYYY-MM-DD sort as they fall. */
export const laterDay = (a: string, b: string): string => [a, b].sort()[1] as string
