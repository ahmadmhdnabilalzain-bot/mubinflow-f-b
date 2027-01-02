import type { AttendanceIssue } from '@mubinflow/contracts'
import { JUVENILE, type LabourRules } from '@mubinflow/uae-rules'
import { minutesInWindow } from './time.ts'

export interface ClockedDay {
  /** Stretches of work in minutes of the day, breaks taken out. */
  segments: readonly [number, number][]
  workedMinutes: number
  breakMinutes: number
}

export interface ClockedFacts {
  rules: LabourRules
  /** The person's normal day on this date, Ramadan taken off. */
  normalMinutes: number
  /** Worked in the three weeks that end with this day. */
  threeWeekMinutes: number
  age: number | null
  restDayOrHoliday: boolean
}

/** What the law says about one day as it was clocked. */
export function clockedIssues(work: ClockedDay, facts: ClockedFacts): AttendanceIssue[] {
  if (work.workedMinutes <= 0) return []
  const { rules } = facts
  const out: AttendanceIssue[] = []
  // No more than five hours in a row, and an hour of breaks in a day longer than that.
  const long = work.segments.some(([from, to]) => to - from > rules.breakAfterMinutes)
  if (long || (work.workedMinutes > rules.breakAfterMinutes && work.breakMinutes < rules.breakMinutes)) {
    out.push('break_missed')
  }
  const over = work.workedMinutes - facts.normalMinutes
  if (over > rules.maxOvertimeMinutes) out.push('overtime_limit')
  if (facts.threeWeekMinutes > rules.threeWeekMinutes) out.push('over_3_weeks')
  if (facts.age !== null && facts.age < JUVENILE.adultAge) {
    if (work.workedMinutes > JUVENILE.dailyMinutes) out.push('juvenile_hours')
    const night = work.segments.some((s) => minutesInWindow(s, JUVENILE.nightFrom, JUVENILE.nightTo) > 0)
    if (night) out.push('juvenile_night')
    if (over > 0) out.push('juvenile_overtime')
    if (facts.restDayOrHoliday) out.push('juvenile_day')
  }
  return out
}
