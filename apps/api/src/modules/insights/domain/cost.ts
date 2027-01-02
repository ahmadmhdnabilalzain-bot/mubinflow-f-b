import { allocate } from '@mubinflow/core'

/**
 * Shares what a line cost between the invoice lines that sold it. A dish split between two bills pays for it half
 * each, and no fils is lost. Lines with no quantity left over take nothing.
 */
export function shareCost(costFils: number, quantities: readonly number[]): number[] {
  if (quantities.length === 0) return []
  const sum = quantities.reduce((s, q) => s + q, 0)
  return sum <= 0 ? quantities.map(() => 0) : allocate(costFils, [...quantities])
}
