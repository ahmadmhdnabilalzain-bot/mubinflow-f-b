/**
 * The break-even clock: when today's sales will have covered today's costs, if the rest of the day sells as this day of
 * the week usually does.
 */

/** Under this many earlier days of the same weekday, a time would be a guess. */
export const LEAST_DAYS = 2

export interface HourSales {
  /** Hour of the day in the UAE, 0 to 23. */
  hour: number
  /** What that hour usually brings, before VAT. */
  usualFils: number
}

/** Minutes after the business day's own midnight, so that 1500 is one in the morning. Null: not on a usual day. */
export function expectedMinute(
  usual: readonly HourSales[],
  closingHour: number,
  now: { hour: number; minute: number },
  missingFils: number,
): number | null {
  const place = (hour: number) => (hour < closingHour ? hour + 24 : hour)
  const from = place(now.hour) * 60 + now.minute
  let left = missingFils
  for (const { hour, usualFils } of [...usual].sort((a, b) => place(a.hour) - place(b.hour))) {
    const start = place(hour) * 60
    if (start + 60 <= from || usualFils <= 0) continue
    const begin = Math.max(from, start)
    // The part of the hour still to come brings its part of what the hour usually does.
    const brings = (usualFils * (start + 60 - begin)) / 60
    if (brings >= left) return Math.ceil(begin + (left / usualFils) * 60)
    left -= brings
  }
  return null
}

/** "21:15", to the five minutes: the clock does not claim to know the minute. */
export function clockText(minutes: number): string {
  const rounded = Math.ceil(minutes / 5) * 5
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(Math.floor(rounded / 60) % 24)}:${pad(rounded % 60)}`
}
