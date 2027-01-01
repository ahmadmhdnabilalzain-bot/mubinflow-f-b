import type { InvoiceLine, InvoiceTotals, SaleLine } from '@mubinflow/contracts'
import { computeTax, type FeeProfile, type VatBreakdown } from '@mubinflow/core'

export interface TaxedDocument {
  lines: InvoiceLine[]
  totals: InvoiceTotals
  vatBreakdown: VatBreakdown[]
}

/** Works out tax for lines of a sale or credit note. */
export function taxDocument(
  lines: readonly SaleLine[],
  profile: FeeProfile,
  roundingFils = 0,
): TaxedDocument {
  const result = computeTax(
    lines.map((l) => ({
      id: l.lineId,
      amountFils: l.amountFils,
      vatCategory: l.vatCategory,
      chargeable: l.chargeable,
    })),
    profile,
  )
  return {
    lines: lines.map((line, i) => ({
      ...line,
      netFils: result.lines[i]?.netFils ?? 0,
      vatFils: result.lines[i]?.vatFils ?? 0,
    })),
    vatBreakdown: result.vatBreakdown,
    totals: {
      netFils: result.netFils,
      discountFils: lines.reduce((s, l) => s + l.discountFils, 0),
      serviceChargeFils: result.serviceChargeFils,
      municipalityFeeFils: result.municipalityFeeFils,
      vatFils: result.vatFils,
      roundingFils,
      totalFils: result.totalFils + roundingFils,
    },
  }
}
