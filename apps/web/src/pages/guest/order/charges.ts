import type { GuestCharges } from '@mubinflow/contracts'
import { computeTax } from '@mubinflow/core'

/** Whether VAT comes on top of the menu prices, or is inside them already. */
export const vatIsAdded = (priceBasis: GuestCharges['priceBasis']): boolean => priceBasis === 'exclusive'

export interface CartLine {
  amountFils: number
  noVat: boolean
}

/**
 * What the guest will be billed for what is in the basket, worked out as the bill is: service charge and fee where
 * they are not in the prices already, and neither of them on bringing it.
 */
export function payable(lines: readonly CartLine[], charges: GuestCharges, feeFils: number): number {
  const fee = feeFils > 0 ? [{ amountFils: feeFils, noVat: false, chargeable: false }] : []
  const all = [...lines.map((l) => ({ ...l, chargeable: true })), ...fee]
  return computeTax(
    all.map(({ amountFils, noVat, chargeable }, i) => ({
      id: String(i),
      amountFils,
      // Zero-rated, exempt and outside VAT all add nothing, which is all the basket needs.
      vatCategory: noVat ? ('Z' as const) : ('S' as const),
      chargeable,
    })),
    charges,
  ).totalFils
}
