/** What comes out of what goes in, from the scale. Shares are in basis points: 10000 = nothing is lost. */

export interface YieldWeighing {
  inQty: number
  outQty: number
}

/** The usable share over the weighings given, the larger ones counting for more. Never under 1%. */
export function usableShare(tests: readonly YieldWeighing[]): number | null {
  const into = tests.reduce((sum, t) => sum + t.inQty, 0)
  if (into <= 0) return null
  const out = tests.reduce((sum, t) => sum + t.outQty, 0)
  return Math.min(10_000, Math.max(100, Math.round((out * 10_000) / into)))
}

/** One box is not a habit: the figure offered rests on the last three. */
export const TESTS_COUNTED = 3
