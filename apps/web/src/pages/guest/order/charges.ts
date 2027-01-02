import type { GuestCharges } from '@mubinflow/contracts'
import { computeTax } from '@mubinflow/core'

/** Whether VAT comes on top of the menu prices, or is inside them already. */
export const vatIsAdded = (priceBasis: GuestCharges['priceBasis']): boolean => priceBasis === 'exclusive'

/** What is said under the basket before ordering: each charge with its rate. */
export function notices(charges: GuestCharges) {
  const rate = (
    key:
      | 'charge.service_added'
      | 'charge.service_included'
      | 'charge.municipality_added'
      | 'charge.municipality_included'
      | 'charge.vat_added'
      | 'charge.vat_included',
    bp: number,
  ) => (bp > 0 ? [[key, { percent: bp / 100 }] as const] : [])
  // Where everything is included nothing is added, and the sentence says so.
  const included = charges.priceBasis === 'all_inclusive'
  return [
    ...rate(included ? 'charge.service_included' : 'charge.service_added', charges.serviceChargeBp),
    ...rate(
      included ? 'charge.municipality_included' : 'charge.municipality_added',
      charges.municipalityFeeBp,
    ),
    ...rate(vatIsAdded(charges.priceBasis) ? 'charge.vat_added' : 'charge.vat_included', charges.vatBp),
  ]
}

/** What was given on top of the bill, across its payments. */
export const tipFils = (payments: readonly { tipFils: number }[]): number =>
  payments.reduce((sum, p) => sum + p.tipFils, 0)

export interface CartLine {
  amountFils: number
  noVat: boolean
}

/**
 * What the guest will be billed for what is in the basket, worked out as the bill is: service charge and fee where
 * they are not in the prices already, and neither of them on bringing it.
 */
export const payable = (lines: readonly CartLine[], charges: GuestCharges, feeFils: number): number =>
  priced(lines, charges, feeFils).totalFils

/** Every charge on the basket as an amount, so that each is seen before the order is confirmed. */
export function priced(lines: readonly CartLine[], charges: GuestCharges, feeFils: number) {
  const fee = feeFils > 0 ? [{ amountFils: feeFils, noVat: false, chargeable: false }] : []
  const all = [...lines.map((l) => ({ ...l, chargeable: true })), ...fee]
  const result = computeTax(
    all.map(({ amountFils, noVat, chargeable }, i) => ({
      id: String(i),
      amountFils,
      // Zero-rated, exempt and outside VAT all add nothing, which is all the basket needs.
      vatCategory: noVat ? ('Z' as const) : ('S' as const),
      chargeable,
    })),
    charges,
  )
  return { ...result, discountFils: 0, roundingFils: 0 }
}
