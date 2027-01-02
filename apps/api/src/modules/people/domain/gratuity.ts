import { addDays, daysBetween, type Fils, roundDiv } from '@mubinflow/core'
import type { LabourRules } from '@mubinflow/uae-rules'
import { addMonths, monthsServed } from './time.ts'

/** Days of service up to and including a day: whole years count 365 each, the rest by the calendar. */
export function serviceDays(start: string, lastDay: string): number {
  if (lastDay < start) return 0
  const years = Math.floor(monthsServed(start, lastDay) / 12)
  return years * 365 + daysBetween(addMonths(start, years * 12), addDays(lastDay, 1))
}

export interface GratuityInput {
  start: string
  lastDay: string
  basicFils: Fils
  /** The whole monthly wage, which caps the total. */
  wageFils: Fils
  unpaidDays: number
  partTime: boolean
  weeklyHours: number
  rules: LabourRules
}

/**
 * The end-of-service amount built up so far: 21 days of basic wage for each of the first five years,
 * 30 for each after, never above two years' wage. It is owed only after one year.
 */
export function gratuity(input: GratuityInput): { provisionFils: Fils; payableFils: Fils; days: number } {
  const { rules } = input
  const days = Math.max(0, serviceDays(input.start, input.lastDay) - input.unpaidDays)
  const firstFive = Math.min(days, 5 * 365)
  const weighted = rules.gratuityDaysFirstFive * firstFive + rules.gratuityDaysAfterFive * (days - firstFive)
  const full = rules.weeklyMinutes / 60
  const hours = input.partTime ? Math.min(input.weeklyHours, full) : full
  const amount = Number(
    roundDiv(
      BigInt(input.basicFils) * BigInt(weighted) * BigInt(hours),
      BigInt(rules.dayDivisor) * 365n * BigInt(full),
    ),
  )
  const provisionFils = Math.min(amount, input.wageFils * rules.gratuityCapMonths)
  return { provisionFils, payableFils: days >= 365 ? provisionFils : 0, days }
}
