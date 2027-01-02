import { holidayYear } from './holidays.ts'
import type { Dated } from './rule.ts'

/**
 * Fees a guest was not shown before ordering are paid back within so many working days (docs/research/02, C8).
 * Read in the press about Dubai's guidance for delivery platforms, not in the text itself.
 */
export const FEE_REFUND: Dated & { workingDays: number } = {
  validFrom: '2025-01-01',
  source: 'Dubai DCCPFT guidelines for online food delivery, 2025 (press report)',
  confidence: 'reported',
  workingDays: 7,
}

/** Saturday, Sunday and public holidays are not working days. Lunar holidays may still move by a day. */
const isWorkingDay = (day: string): boolean => {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  if (weekday === 0 || weekday === 6) return false
  return !holidayYear(Number(day.slice(0, 4)))?.days.some((h) => h.date === day)
}

/** The last day to pay back a fee that was asked back on `asked`. Counting starts the day after. */
export function feeRefundDue(asked: string): string {
  let day = asked
  for (let left = FEE_REFUND.workingDays; left > 0; ) {
    day = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    if (isWorkingDay(day)) left -= 1
  }
  return day
}
