import { allocate } from '@mubinflow/core'
import { addMonths, monthOf, monthRange } from './periods.ts'

/** How much of an asset is used up in each month of its life, from the month it was bought. */
export function depreciationPlan(asset: {
  boughtOn: string
  costFils: number
  residualFils: number
  months: number
}): { month: string; fils: number }[] {
  const shares = allocate(
    asset.costFils - asset.residualFils,
    Array.from({ length: asset.months }, () => 1),
  )
  return shares.map((fils, i) => ({ month: addMonths(monthOf(asset.boughtOn), i), fils }))
}

export type LoanMethod = 'equal_payments' | 'equal_principal'

export interface Instalment {
  number: number
  dueDate: string
  principalFils: number
  interestFils: number
}

/** The same day of the month, or its last day when the month is shorter. */
function monthsLater(date: string, count: number): string {
  const month = addMonths(monthOf(date), count)
  const day = `${month}-${date.slice(8)}`
  const { to } = monthRange(month)
  return day > to ? to : day
}

/**
 * The instalments of a loan. Interest is worked out on what is still owed, a twelfth of the yearly rate each month.
 * The last instalment takes the remainder, so the principal is repaid to the fil.
 */
export function loanSchedule(loan: {
  principalFils: number
  rateBp: number
  months: number
  firstDue: string
  method: LoanMethod
}): Instalment[] {
  const rate = loan.rateBp / 10_000 / 12
  const payment =
    rate === 0
      ? loan.principalFils / loan.months
      : (loan.principalFils * rate) / (1 - (1 + rate) ** -loan.months)
  const equal = allocate(
    loan.principalFils,
    Array.from({ length: loan.months }, () => 1),
  )
  let owed = loan.principalFils
  return Array.from({ length: loan.months }, (_, i) => {
    const interestFils = Math.round(owed * rate)
    const wanted =
      i === loan.months - 1
        ? owed
        : loan.method === 'equal_principal'
          ? (equal[i] as number)
          : Math.round(payment) - interestFils
    const principalFils = Math.max(0, Math.min(wanted, owed))
    owed -= principalFils
    return { number: i + 1, dueDate: monthsLater(loan.firstDue, i), principalFils, interestFils }
  })
}
