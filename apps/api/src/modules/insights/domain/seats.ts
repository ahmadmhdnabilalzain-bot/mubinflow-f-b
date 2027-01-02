/** What a seat earns, and which tables stand where nobody wants to sit. */

/** A table is judged only over this many trading days. */
export const LEAST_DAYS_TO_JUDGE = 14
/** Under this share of the usual table, a seat, it is pointed out. */
const WEAK_SHARE = 0.5

/** Money of one bill on several tables pushed together, shared so that nothing is lost to rounding. */
export function shareFils(fils: number, ways: number): number[] {
  const each = Math.trunc(fils / ways)
  const rest = fils - each * ways
  return Array.from({ length: ways }, (_, i) => each + (i < Math.abs(rest) ? Math.sign(rest) : 0))
}

/** The middle value: half the tables earn more a seat, half less. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
}

export function weakTables(perSeatDay: readonly number[], days: number): boolean[] {
  const usual = median(perSeatDay)
  return perSeatDay.map(
    (v) => days >= LEAST_DAYS_TO_JUDGE && perSeatDay.length >= 3 && v < usual * WEAK_SHARE,
  )
}
