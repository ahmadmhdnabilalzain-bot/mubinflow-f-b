/** Measures how hard the last weeks were for one person, from the days they actually worked. */
import type { StrainFlag, StrainLimits } from '@mubinflow/contracts'
import { addDays, daysBetween } from '@mubinflow/core'
import { toMinutes } from './time.ts'

/** One finished day of work. Minutes count from midnight of `day`, so after midnight is above 1440. */
export interface WorkedStretch {
  day: string
  fromMinute: number
  toMinute: number
  workedMinutes: number
}

export function strain(days: readonly WorkedStretch[], limits: StrainLimits) {
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day))
  const late = toMinutes(limits.lateAfter)
  // "01:00" as a late hour means the next morning.
  const lateFrom = late < 12 * 60 ? late + 24 * 60 : late
  const lateNights = sorted.filter((d) => d.toMinute > lateFrom).length
  let shortRests = 0
  let shortestRestMinutes: number | null = null
  for (let i = 1; i < sorted.length; i++) {
    const before = sorted[i - 1] as WorkedStretch
    const next = sorted[i] as WorkedStretch
    const rest = daysBetween(before.day, next.day) * 24 * 60 + next.fromMinute - before.toMinute
    if (shortestRestMinutes === null || rest < shortestRestMinutes) shortestRestMinutes = rest
    if (rest < limits.restHours * 60) shortRests += 1
  }
  let maxWeekMinutes = 0
  for (const day of sorted) {
    const from = addDays(day.day, -6)
    const sum = sorted
      .filter((d) => d.day >= from && d.day <= day.day)
      .reduce((total, d) => total + d.workedMinutes, 0)
    maxWeekMinutes = Math.max(maxWeekMinutes, sum)
  }
  const flags: StrainFlag[] = []
  if (lateNights >= limits.lateNights) flags.push('late_nights')
  if (shortRests >= limits.shortRests) flags.push('short_rest')
  if (maxWeekMinutes > limits.weekHours * 60) flags.push('long_week')
  return { flags, lateNights, shortRests, shortestRestMinutes, maxWeekMinutes }
}
