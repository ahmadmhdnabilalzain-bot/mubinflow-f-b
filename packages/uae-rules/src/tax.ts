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

/** The corporate tax return and payment are due this many months after the financial year ends. */
export const CORPORATE_TAX_RETURN: Dated & { dueMonths: number } = {
  dueMonths: 9,
  validFrom: '2023-06-01',
  source: 'Decree-Law 47 of 2022, as read in docs/research/01, section 6',
  confidence: 'reported',
}

export const VAT_RETURN: Dated & { dueDays: number; invoiceWithinDays: number } = {
  dueDays: 28,
  invoiceWithinDays: 14,
  validFrom: '2018-01-01',
  source: 'VAT law Art. 67; 28-day filing date not seen in an official text',
  confidence: 'unclear',
}

/** When a business must, or may, register for VAT: taxable supplies and imports of the last 12 months. */
export const VAT_REGISTRATION: Dated & { mandatoryFils: Fils; voluntaryFils: Fils; applyWithinDays: number } =
  {
    mandatoryFils: 37_500_000,
    voluntaryFils: 18_750_000,
    applyWithinDays: 30,
    validFrom: '2018-01-01',
    source: 'Federal Tax Authority, https://tax.gov.ae/en/taxes/Vat/vat.topics/registration.for.vat.aspx',
    confidence: 'reported',
  }

/**
 * A sweetened drink made in a restaurant is outside excise only while it is served open, to be drunk now. Sold sealed,
 * such as a bottled iced tea, it is not: the maker may have to register as a producer.
 */
export const HOUSE_DRINK_EXCISE: Dated = {
  validFrom: '2026-01-01',
  source:
    'Cabinet Decision 197 of 2025 Art. 7(5)(f), https://mof.gov.ae/wp-content/uploads/2025/12/Cabinet-Decision-No.197-of-2025-on-Excise-Goods-Excise-Tax-Rates-and-the-Methods-of-Calculating-the-Excise-en-11.12.25.pdf',
  confidence: 'official',
}

/** Goods given away are no deemed supply up to these amounts, each over 12 months. */
export const DEEMED_SUPPLY: Dated & { perRecipientFils: Fils; perYearVatFils: Fils } = {
  perRecipientFils: 50_000,
  perYearVatFils: 200_000,
  validFrom: '2018-01-01',
  source: 'VAT Executive Regulation, https://solvefortax.com/uae-vat/deemed-supply',
  confidence: 'reported',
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

export const VAT_RETENTION: Dated & { years: number; whileRefundOpenYears: number } = {
  years: 5,
  whileRefundOpenYears: 2,
  validFrom: '2026-04-01',
  source:
    'Cabinet Decision 17 of 2026, https://mof.gov.ae/en/news/ministry-of-finance-announces-amendments-to-tax-procedures-executive-regulations-effective-april-2026/',
  confidence: 'reported',
}

/** The last day the records of a tax period have to be kept for VAT. Corporate tax asks longer: RECORD_RETENTION. */
export function vatRecordsKeptUntil(periodEnd: string, refundClaimOpen: boolean): string {
  const years = VAT_RETENTION.years + (refundClaimOpen ? VAT_RETENTION.whileRefundOpenYears : 0)
  const [y, m, d] = periodEnd.split('-').map(Number) as [number, number, number]
  // The same day years later; where that month is shorter, its last day.
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate()
  return new Date(Date.UTC(y + years, m - 1, Math.min(d, last))).toISOString().slice(0, 10)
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
  source:
    'Ministerial Decisions 244 of 2025, 66 and 197 of 2026, https://mof.gov.ae/wp-content/uploads/2026/10/Ministerial-Decision-No.-197-of-2026-%E2%80%93-Amending-Certain-Provisions-of-Ministerial-Decision-No.-243-of-2025-on-the-Electronic-Invoicing-System_En.pdf',
  confidence: 'official',
}

export const CORPORATE_TAX: Dated & {
  thresholdFils: Fils
  rateBp: number
  smallBusinessRevenueFils: Fils
  smallBusinessLastPeriodEnd: string
  auditRevenueFils: Fils
  /** The return and the payment are due this long after the tax period ends. */
  filingMonths: number
} = {
  thresholdFils: 37_500_000,
  rateBp: 900,
  smallBusinessRevenueFils: 300_000_000,
  smallBusinessLastPeriodEnd: '2029-12-31',
  auditRevenueFils: 5_000_000_000,
  filingMonths: 9,
  validFrom: '2023-06-01',
  source:
    'Decree-Law 47 of 2022; Ministerial Decision 131 of 2026; audits: https://mof.gov.ae/wp-content/uploads/2025/04/Ministerial-Decision-No.-84-of-2025-on-Audited-Financial-Statements.pdf',
  confidence: 'official',
}

/**
 * Old official statements call a service charge illegal at a restaurant that is not part of a hotel;
 * newer guides disagree. So switching it on there needs the owner to confirm a warning.
 */
export function serviceChargeNeedsWarning(branch: { insideHotel: boolean; zone: string }): boolean {
  return !branch.insideHotel && branch.zone === 'mainland'
}
