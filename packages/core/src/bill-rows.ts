import type { Fils } from './money.ts'

export interface BillSums {
  discountFils: Fils
  serviceChargeFils: Fils
  municipalityFeeFils: Fils
  roundingFils: Fils
  totalFils: Fils
}

export interface BillRow {
  key: 'discount' | 'service' | 'municipality' | 'vat'
  fils: Fils
}

/**
 * The rows between the prices on a bill and its total. A reader adds the prices and then `added`, and comes to
 * the total (before cash rounding, which has its own row). `included` is only told: the prices carry it already.
 *
 * `linesFils` is the sum of the prices shown, which are after discounts.
 */
export function billRows(sums: BillSums, linesFils: Fils): { added: BillRow[]; included: BillRow[] } {
  const extra = sums.totalFils - sums.roundingFils - linesFils
  const charges: BillRow[] = [
    { key: 'service', fils: sums.serviceChargeFils },
    { key: 'municipality', fils: sums.municipalityFeeFils },
  ]
  const onTop = extra > 0
  // VAT on what is added has no figure of its own in the totals: it is whatever the charges do not explain.
  const vat = extra - sums.serviceChargeFils - sums.municipalityFeeFils
  const shown = (rows: BillRow[]) => rows.filter((r) => r.fils !== 0)
  return {
    added: onTop ? shown([...charges, { key: 'vat', fils: vat }]) : [],
    included: shown([{ key: 'discount', fils: sums.discountFils }, ...(onTop ? [] : charges)]),
  }
}
