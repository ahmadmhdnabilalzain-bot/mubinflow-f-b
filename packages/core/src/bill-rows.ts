import type { Fils } from './money.ts'

/** The figures a bill's total is made of, as tax works them out. */
export interface BillFigures {
  discountFils: Fils
  serviceChargeFils: Fils
  municipalityFeeFils: Fils
  roundingFils: Fils
  totalFils: Fils
}

export interface BillRow {
  kind: 'service' | 'municipality' | 'vat' | 'rounding'
  fils: Fils
}

/** A charge that may be part of the prices. */
export interface Charge {
  kind: 'service' | 'municipality'
  fils: Fils
}

export interface BillRows {
  /** What stands between the sum of the lines and the total. The lines and these always add up to it. */
  added: BillRow[]
  /** Charges that are already inside the prices on the lines. */
  included: Charge[]
  /** Already taken off the lines. */
  discountFils: Fils
}

/**
 * How a guest gets from the prices on the lines to the total. Menu prices may already hold service charge, fee and VAT,
 * or some of them may be added on top: what is added is told from what the lines come to, not from a setting.
 */
export function billRows(linesFils: Fils, totals: BillFigures): BillRows {
  const onTop = totals.totalFils - totals.roundingFils - linesFils
  const both: Charge[] = [
    { kind: 'service', fils: totals.serviceChargeFils },
    { kind: 'municipality', fils: totals.municipalityFeeFils },
  ]
  const charges = both.filter((row) => row.fils !== 0)
  const added: BillRow[] =
    onTop === 0
      ? []
      : [
          ...charges,
          // VAT on the charges, and on the dishes where prices are without it.
          { kind: 'vat', fils: onTop - charges.reduce((sum, row) => sum + row.fils, 0) },
        ]
  if (totals.roundingFils !== 0) added.push({ kind: 'rounding', fils: totals.roundingFils })
  return {
    added: added.filter((row) => row.fils !== 0),
    included: onTop === 0 ? charges : [],
    discountFils: totals.discountFils,
  }
}
