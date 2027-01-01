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
}): CorporateTax {
  const { year, revenueFils, profitFils, addBackFils } = input
  const taxableFils = Math.max(0, profitFils + addBackFils)
  const smallBusinessRelief =
    Math.max(revenueFils, input.earlierRevenueFils) <= CORPORATE_TAX.smallBusinessRevenueFils &&
    `${year}-12-31` <= CORPORATE_TAX.smallBusinessLastPeriodEnd
  const taxFils = smallBusinessRelief
    ? 0
    : applyRate(Math.max(0, taxableFils - CORPORATE_TAX.thresholdFils), CORPORATE_TAX.rateBp)
  return {
    year,
    revenueFils,
    profitFils,
    addBackFils,
    taxableFils,
    smallBusinessRelief,
    thresholdFils: CORPORATE_TAX.thresholdFils,
    rateBp: CORPORATE_TAX.rateBp,
    taxFils,
    needsAudit: revenueFils > CORPORATE_TAX.auditRevenueFils,
  }
}
