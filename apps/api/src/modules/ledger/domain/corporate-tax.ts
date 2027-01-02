import type { CorporateTax } from '@mubinflow/contracts'
import { applyRate } from '@mubinflow/core'
import { CORPORATE_TAX } from '@mubinflow/uae-rules'

/** A working paper, not a tax return: 9% of profit above AED 375,000, or nothing under small business relief. */
export function corporateTax(input: {
  year: number
  revenueFils: number
  /** The highest revenue of any earlier year: relief is lost once it was passed. */
  earlierRevenueFils: number
  profitFils: number
  addBackFils: number
  freeZonePerson?: boolean
  taxGroup?: boolean
  /** A free zone person's profit from qualifying activities, as the business states it. */
  qualifyingFils?: number
}): CorporateTax {
  const { year, revenueFils, profitFils, addBackFils } = input
  const taxableFils = Math.max(0, profitFils + addBackFils)
  const freeZone = input.freeZonePerson ?? false
  const qualifyingFils = freeZone ? Math.min(input.qualifyingFils ?? 0, taxableFils) : 0
  const smallBusinessRelief =
    !freeZone &&
    Math.max(revenueFils, input.earlierRevenueFils) <= CORPORATE_TAX.smallBusinessRevenueFils &&
    `${year}-12-31` <= CORPORATE_TAX.smallBusinessLastPeriodEnd
  const taxFils = smallBusinessRelief
    ? 0
    : // A free zone person pays 0% on qualifying income only, with no 0% band on the rest: 9% from the first dirham.
      // A restaurant's sales to guests are taken not to qualify unless the business says otherwise.
      applyRate(
        freeZone ? taxableFils - qualifyingFils : Math.max(0, taxableFils - CORPORATE_TAX.thresholdFils),
        CORPORATE_TAX.rateBp,
      )
  return {
    year,
    revenueFils,
    profitFils,
    addBackFils,
    taxableFils,
    qualifyingFils,
    smallBusinessRelief,
    thresholdFils: CORPORATE_TAX.thresholdFils,
    rateBp: CORPORATE_TAX.rateBp,
    taxFils,
    needsAudit: freeZone || (input.taxGroup ?? false) || revenueFils > CORPORATE_TAX.auditRevenueFils,
  }
}
