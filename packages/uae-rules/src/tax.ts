import type { Fils } from '@mubinflow/core'
import type { Dated } from './rule.ts'

/**
 * Tax figures outside the fees. Source and confidence of each: docs/research/01.
 * Money is in fils.
 */

/** Exec. Reg. Art. 59: above this, a VAT-registered buyer needs a full invoice with name and address. */
export const SIMPLIFIED_INVOICE_LIMIT: Dated & { limitFils: Fils } = {
  limitFils: 1_000_000,
  validFrom: '2018-01-01',
  source: 'VAT Executive Regulation Art. 59',
  confidence: 'official',
}

/**
 * A VAT-registered buyer of more than the limit gets a full invoice, which names their address. Nothing may be taken
 * for a bill that could not then be invoiced.
 */
export function needsBuyerAddress(
  buyer: { trn?: string | null | undefined; address?: string | null | undefined } | null | undefined,
  totalFils: Fils,
): boolean {
  return !!buyer?.trn && !buyer.address && totalFils > SIMPLIFIED_INVOICE_LIMIT.limitFils
}

export const VAT_RETURN: Dated & { dueDays: number; invoiceWithinDays: number } = {
  dueDays: 28,
  invoiceWithinDays: 14,
  validFrom: '2018-01-01',
  source: 'VAT law Art. 67; 28-day filing date not seen in an official text',
  confidence: 'unclear',
}

/** Ministerial Decision 256 of 2026: no input VAT on large cash purchases. */
export const CASH_PURCHASE_LIMIT: Dated & { perSupplyFils: Fils; perYearFils: Fils } = {
  perSupplyFils: 10_000_000,
  perYearFils: 100_000_000,
  validFrom: '2027-01-01',
  source:
    'Ministerial Decision 256 of 2026, https://mof.gov.ae/wp-content/uploads/2026/12/Ministerial-Decision-No.-256-of-2026-On-the-Financial-Threshold-and-Controls-Relating-to-Disallowance-of-Input-Tax-Recovery-Where-the-Consideration-is-Paid-or-Intended-to-be-Paid-in-Cash-en.pdf',
  confidence: 'official',
}

export const RECORD_RETENTION: Dated & { years: number } = {
  years: 7,
  validFrom: '2022-01-01',
  source: 'Corporate tax law Art. 56 (7 years); VAT records 5 years',
  confidence: 'reported',
}

export const EINVOICING: Dated & {
  largeRevenueFils: Fils
  large: { appointBy: string; liveBy: string }
  others: { appointBy: string; liveBy: string }
  issueWithinBusinessDays: number
} = {
  largeRevenueFils: 5_000_000_000,
  large: { appointBy: '2026-10-30', liveBy: '2027-01-01' },
  others: { appointBy: '2027-03-31', liveBy: '2027-07-01' },
  issueWithinBusinessDays: 14,
  validFrom: '2026-07-01',
  source: 'Ministerial Decisions 244 of 2025, 66 and 197 of 2026',
  confidence: 'official',
}

export const CORPORATE_TAX: Dated & {
  thresholdFils: Fils
  rateBp: number
  smallBusinessRevenueFils: Fils
  smallBusinessLastPeriodEnd: string
  auditRevenueFils: Fils
} = {
  thresholdFils: 37_500_000,
  rateBp: 900,
  smallBusinessRevenueFils: 300_000_000,
  smallBusinessLastPeriodEnd: '2029-12-31',
  auditRevenueFils: 5_000_000_000,
  validFrom: '2023-06-01',
  source: 'Decree-Law 47 of 2022; Ministerial Decision 131 of 2026',
  confidence: 'official',
}

/**
 * Old official statements call a service charge illegal at a restaurant that is not part of a hotel;
 * newer guides disagree. So switching it on there needs the owner to confirm a warning.
 */
export function serviceChargeNeedsWarning(branch: { insideHotel: boolean; zone: string }): boolean {
  return !branch.insideHotel && branch.zone === 'mainland'
}
