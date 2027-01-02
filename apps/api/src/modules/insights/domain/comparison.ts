/** Comparing with similar venues without anybody being recognisable. Pure: no database, no clock. */

/** Below this many other companies nothing is shown. */
export const LEAST_OTHERS = 10
/** A venue with fewer bills in a month says too little to count. */
export const LEAST_BILLS = 50

export const COMPARED = ['avg_bill', 'food_cost', 'discounts', 'cancelled'] as const
export type Compared = (typeof COMPARED)[number]

/** Money to the whole dirham, shares to half a percent: a figure cannot point back at whose it was. */
export const rounded = (metric: Compared, value: number): number => {
  const step = metric === 'avg_bill' ? 100 : 50
  return Math.round(value / step) * step
}

/** The value a share `q` of the venues lie under, between the two nearest ones. */
export function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (sorted.length - 1) * q
  const low = Math.floor(at)
  const a = sorted[low] ?? 0
  const b = sorted[Math.min(low + 1, sorted.length - 1)] ?? a
  return a + (b - a) * (at - low)
}

/** The middle and the middle half, or nothing when too few can be counted. Never the lowest or the highest. */
export function spread(metric: Compared, others: readonly (number | null)[]) {
  const known = others.filter((v): v is number => v !== null)
  if (known.length < LEAST_OTHERS) return null
  return {
    low: rounded(metric, quantile(known, 0.25)),
    middle: rounded(metric, quantile(known, 0.5)),
    high: rounded(metric, quantile(known, 0.75)),
  }
}
