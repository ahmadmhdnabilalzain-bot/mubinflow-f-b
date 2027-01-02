import { applyRate } from '@mubinflow/core'

/** What a payment company was agreed to charge, against what it did charge. Pure rules: no database, no clock. */

export const SCHEMES = [
  'visa',
  'mastercard',
  'amex',
  'jaywan',
  'unionpay',
  'diners',
  'jcb',
  'discover',
  'mada',
  'other',
] as const
export type CardScheme = (typeof SCHEMES)[number]
/** domestic: a card issued in the UAE. */
export type CardArea = 'domestic' | 'international'

export interface FeeRule {
  method: 'card' | 'online'
  /** Empty: every company. */
  provider: string
  /** Null: every card. */
  scheme: CardScheme | null
  area: CardArea | null
  rateBp: number
  fixedFils: number
  /** Days after the sale by which the money is due in the bank. */
  payoutDays: number
}

export interface MoneyIn {
  id: string
  method: 'card' | 'online'
  provider: string
  scheme: CardScheme | null
  area: CardArea | null
  /** Everything the card paid, tip included. */
  amountFils: number
}

/** VAT on a company's fee, in basis points. */
const FEE_VAT_BP = 500

/**
 * The rule that says the most about this payment: naming the company counts for more than naming the card, which
 * counts for more than naming where the card is from. A rule that names a card does not cover an unknown one.
 */
export function ruleFor(rules: readonly FeeRule[], payment: MoneyIn): FeeRule | null {
  const weight = (rule: FeeRule) => (rule.provider ? 4 : 0) + (rule.scheme ? 2 : 0) + (rule.area ? 1 : 0)
  const fitting = rules.filter(
    (rule) =>
      rule.method === payment.method &&
      (!rule.provider || rule.provider.trim().toLowerCase() === payment.provider.trim().toLowerCase()) &&
      (!rule.scheme || rule.scheme === payment.scheme) &&
      (!rule.area || rule.area === payment.area),
  )
  return fitting.sort((a, b) => weight(b) - weight(a))[0] ?? null
}

export interface FeeCheck {
  /** Without VAT. Only of the payments a rule covers. */
  expectedFeeFils: number
  /** Payments no agreed fee covers: then nothing can be claimed for this payout. */
  notCovered: number
  /** What was taken above the agreement, VAT on it included. 0 when it fits or cannot be told. */
  overFils: number
}

/** One payout: the fee and the VAT the company kept, against the agreed fee of each payment in it. */
export function checkPayout(
  payments: readonly MoneyIn[],
  rules: readonly FeeRule[],
  charged: { feeFils: number; feeVatFils: number },
): FeeCheck {
  let expectedFeeFils = 0
  let notCovered = 0
  for (const payment of payments) {
    const rule = ruleFor(rules, payment)
    if (!rule) notCovered++
    else expectedFeeFils += applyRate(payment.amountFils, rule.rateBp) + rule.fixedFils
  }
  // A fils of rounding on each payment is not worth a letter.
  const excess = charged.feeFils - expectedFeeFils
  const over = !notCovered && excess > payments.length ? excess : 0
  const vat = over && charged.feeVatFils ? applyRate(over, FEE_VAT_BP) : 0
  return { expectedFeeFils, notCovered, overFils: over + vat }
}
