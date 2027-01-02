/** What spot weighing says about how portions are served. Pure. */
export interface Check {
  expectedQty: number
  weighedQty: number
}

export interface Tally {
  checks: number
  /** How far the plates were from the recipe on average, in basis points. Above zero: too much went out. */
  overBp: number
  /** What went out above the recipe on the plates weighed, in milli base units; below zero, short of it. */
  extraQty: number
}

export function tally(checks: readonly Check[]): Tally {
  const expected = checks.reduce((s, c) => s + c.expectedQty, 0)
  const weighed = checks.reduce((s, c) => s + c.weighedQty, 0)
  return {
    checks: checks.length,
    overBp: expected > 0 ? Math.round(((weighed - expected) / expected) * 10_000) : 0,
    extraQty: weighed - expected,
  }
}
