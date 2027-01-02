/** When VAT already paid on a sale the guest never paid for may be claimed back. */
import type { Dated } from './rule.ts'

export interface BadDebtRelief extends Dated {
  /** Whole months that must have passed since the supply. */
  monthsAfterSupply: number
}

/**
 * All of these must hold: the VAT was charged and accounted for, the amount is written off in the books, more than
 * six months have passed since the supply, and the debtor has been told what was written off. The system never
 * claims it by itself.
 */
export const BAD_DEBT_RELIEF: BadDebtRelief = {
  monthsAfterSupply: 6,
  validFrom: '2018-01-01',
  source:
    'Federal Decree-Law 8 of 2017 art. 64 and FTA public clarification VATP024, read through secondary summaries only: https://www.mondaq.com/tax-authorities/1054312/adjustment-on-account-of-bad-debts-relief-bdr',
  confidence: 'reported',
}

/** The first day a claim may be made: the day after the months have passed. */
export function reliefFrom(suppliedOn: string): string {
  const [year = 0, month = 1, day = 1] = suppliedOn.split('-').map(Number)
  const target = month - 1 + BAD_DEBT_RELIEF.monthsAfterSupply
  // The end of a shorter month, not the start of the one after it.
  const last = new Date(Date.UTC(year, target + 1, 0)).getUTCDate()
  const passed = new Date(Date.UTC(year, target, Math.min(day, last)))
  passed.setUTCDate(passed.getUTCDate() + 1)
  return passed.toISOString().slice(0, 10)
}
