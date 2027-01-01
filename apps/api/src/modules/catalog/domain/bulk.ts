import type { BulkPriceChange } from '@mubinflow/contracts'
import { applyRate, type Fils, roundToCoin } from '@mubinflow/core'

/** The new usual price. Never below zero, and rounding never turns a price into nothing. */
export function newPrice(old: Fils, change: Pick<BulkPriceChange, 'kind' | 'value' | 'roundToFils'>): Fils {
  const moved = old + (change.kind === 'percent' ? applyRate(old, change.value) : change.value)
  if (moved <= 0) return 0
  const rounded = roundToCoin(moved, change.roundToFils).payable
  return rounded > 0 ? rounded : change.roundToFils
}
