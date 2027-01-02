/**
 * The hours of one business day from the first that sold to the last, none left out: a chart that skips the quiet
 * hours shows them as never having been. The small hours before closing belong to the night before, so they stand last.
 */
export function hoursOfDay<T extends { hour: number }>(
  rows: readonly T[],
  closingHour: number,
  empty: (hour: number) => T,
): T[] {
  if (rows.length === 0) return []
  const place = (hour: number) => (hour < closingHour ? hour + 24 : hour)
  const at = new Map(rows.map((r) => [place(r.hour), r]))
  const first = Math.min(...at.keys())
  const last = Math.max(...at.keys())
  return Array.from({ length: last - first + 1 }, (_, i) => at.get(first + i) ?? empty((first + i) % 24))
}
