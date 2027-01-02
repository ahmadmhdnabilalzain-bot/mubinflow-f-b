/** The UAE is UTC+4 all year. */
export const UAE_OFFSET_MINUTES = 240

/**
 * The trading day a moment belongs to. With a closing hour of 5, a sale at 02:00 belongs to the day before.
 * Returns YYYY-MM-DD.
 */
export function businessDay(
  at: Date,
  closingHour: number,
  offsetMinutes: number = UAE_OFFSET_MINUTES,
): string {
  if (!Number.isInteger(closingHour) || closingHour < 0 || closingHour > 23) {
    throw new RangeError('Closing hour must be between 0 and 23')
  }
  return new Date(at.getTime() + (offsetMinutes - closingHour * 60) * 60_000).toISOString().slice(0, 10)
}

/** Local time of day as "18:05". */
export function localTime(at: Date, offsetMinutes: number = UAE_OFFSET_MINUTES): string {
  return new Date(at.getTime() + offsetMinutes * 60_000).toISOString().slice(11, 16)
}

/** Local calendar date, ignoring the closing hour. */
export function localDate(at: Date, offsetMinutes: number = UAE_OFFSET_MINUTES): string {
  return businessDay(at, 0, offsetMinutes)
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

/** The same day of another month, or its last day where that month is shorter. */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}
