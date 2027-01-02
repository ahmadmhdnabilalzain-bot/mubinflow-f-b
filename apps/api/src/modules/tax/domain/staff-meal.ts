import type { Sale } from '@mubinflow/contracts'
import { allocate, type FeeProfile } from '@mubinflow/core'
import type { z } from 'zod'
import { taxDocument } from './totals.ts'

type Sold = z.output<typeof Sale>

/**
 * A staff meal on which the business charges no VAT: the same money, with no VAT in it. Where the charges stood on top
 * of the menu prices, taking the VAT away would change the total, so the lines then carry the whole of what was paid
 * and no charges are shown.
 */
export function withoutVat(sale: Sold): Sold {
  const before = taxDocument(sale.lines, sale.feeProfile, sale.roundingFils)
  const outside = sale.lines.map((l) =>
    l.vatCategory === 'S' ? { ...l, vatCategory: 'O' as const } : { ...l },
  )
  const profile: FeeProfile = { ...sale.feeProfile, vatBp: 0 }
  const plain = taxDocument(outside, profile, sale.roundingFils)
  if (plain.totals.totalFils === before.totals.totalFils) {
    return { ...sale, lines: outside, feeProfile: profile }
  }
  const total = before.totals.totalFils - sale.roundingFils
  const shares = allocate(
    total,
    sale.lines.map((l) => l.amountFils),
  )
  return {
    ...sale,
    feeProfile: { ...profile, serviceChargeBp: 0, municipalityFeeBp: 0, priceBasis: 'all_inclusive' },
    lines: outside.map((l, i) => ({
      ...l,
      amountFils: shares[i] ?? 0,
      grossFils: (shares[i] ?? 0) + l.discountFils,
      chargeable: false,
    })),
  }
}
