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

/**
 * The days a due month is asked for, counted from its last day: three days before, on the day, and halfway through
 * the grace the venue gives.
 */
export const askDays = (graceDays: number): [number, number, number] => [
  -3,
  0,
  Math.max(1, Math.ceil(graceDays / 2)),
]

/** Whether the next of the three messages is due. A day is never made up for by two at once. */
export const askDue = (today: string, periodEnd: string, graceDays: number, sent: number): boolean => {
  const day = askDays(graceDays)[sent]
  return day !== undefined && today >= addDays(periodEnd, day)
}

/** The grace days are over and the money has not come. */
export const graceOver = (today: string, periodEnd: string, graceDays: number): boolean =>
  today > addDays(periodEnd, graceDays)
