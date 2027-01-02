/** How well a supplier has served, from what was ordered, what came and what was asked for it. Pure. */
export interface Served {
  /** Value of what was due, in fils, and how much of that value arrived. */
  dueFils: number
  arrivedFils: number
  /** Deliveries and overdue orders that had a wanted date, and how many of them were late. */
  dated: number
  late: number
  /** Delivery lines, and those with something refused at the door. */
  lines: number
  refused: number
  /** Average change of the price of what they sell, in basis points. Null: nothing to compare. */
  priceRiseBp: number | null
}

/** A rise of this much loses all the points for price. */
const STEEP_BP = 2_000
const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0)
const clamp = (n: number) => Math.min(1, Math.max(0, n))

export const fillBp = (s: Served): number | null =>
  s.dueFils > 0 ? Math.round(clamp(s.arrivedFils / s.dueFils) * 10_000) : null

/**
 * 100 is everything, on time, accepted, at the same price. Four tenths for what arrived of what was ordered, three for
 * being on time, one for what was fit to take in, two for the price. Null until there is something to judge.
 */
export function score(s: Served): number | null {
  if (s.dueFils === 0 && s.lines === 0 && s.dated === 0) return null
  const filled = s.dueFils > 0 ? clamp(s.arrivedFils / s.dueFils) : 1
  const onTime = 1 - share(s.late, s.dated)
  const accepted = 1 - share(s.refused, s.lines)
  const steady = 1 - clamp((s.priceRiseBp ?? 0) / STEEP_BP)
  return Math.round(40 * filled + 30 * onTime + 10 * accepted + 20 * steady)
}
