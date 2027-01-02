/** Sharing what an app order cost as a whole between its dishes. Pure rules, checked by dish-profit.test.ts. */
import type { Fils } from '@mubinflow/core'

/**
 * Splits an amount in proportion to the weights, in whole fils that add up to it. With nothing to weigh by, each gets
 * the same.
 */
export function share(amount: Fils, weights: readonly number[]): Fils[] {
  const total = weights.reduce((s, w) => s + w, 0)
  const parts = weights.map((w) => (total > 0 ? w / total : 1 / weights.length))
  let given = 0
  let upTo = 0
  return parts.map((part, i) => {
    upTo += part
    const until = i === parts.length - 1 ? amount : Math.round(amount * upTo)
    const mine = until - given
    given = until
    return mine
  })
}

/** What an app kept beyond the agreed commission, as its payout files showed it. */
export const DEDUCTIONS = [
  'refund',
  'promotion',
  'other_fee',
  'commission_differs',
  'vat_differs',
  'value_differs',
  'net_differs',
  'cancelled_charged',
] as const
