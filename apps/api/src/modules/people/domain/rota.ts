import type { Need, RotaWarning } from '@mubinflow/contracts'
import { addDays, type Fils, roundDiv } from '@mubinflow/core'
import {
  ALCOHOL_JOBS,
  ALCOHOL_SERVICE_AGE,
  JUVENILE,
  type LabourRules,
  OUTDOOR_MIDDAY_BAN,
} from '@mubinflow/uae-rules'
import { ageOn, minutesInWindow, overlap, shiftMinutes, span, weekday } from './time.ts'

export interface RotaShift {
  id: string
  staffId: string | null
  day: string
  from: string
  to: string
  breakMinutes: number
  job: string
}

export interface RotaPerson {
  id: string
  startDate: string
  endDate: string | null
  dailyHours: number
  birthDate: string | null
  outdoor: boolean
  job: string
  healthCardExpiresOn: string | null
  /** Until when their training in serving alcohol holds. Null: none on file. */
  alcoholTrainedUntil?: string | null
  restDay?: number
}

export interface RotaContext {
  rules: LabourRules
  isRamadan: (day: string) => boolean
  onLeave: (staffId: string, day: string) => boolean
  alcoholBranch: boolean
  /** Abu Dhabi keeps under-21s away from every job that handles drink, not only the bar. */
  abuDhabi?: boolean
  holidays?: ReadonlySet<string>
}

/**
 * What the law or common sense says about a week's plan. `shifts` should also hold the twenty days before
 * the week, so a missing rest day and three weeks' hours are seen across the week boundary.
 */
export function rotaWarnings(
  week: string,
  people: readonly RotaPerson[],
  shifts: readonly RotaShift[],
  context: RotaContext,
): RotaWarning[] {
  const { rules } = context
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(week, i))
  const out: RotaWarning[] = []
  for (const person of people) {
    const mine = shifts.filter((s) => s.staffId === person.id)
    const inWeek = mine.filter((s) => days.includes(s.day))
    if (inWeek.length === 0) continue
    const add = (day: string, code: RotaWarning['code'], minutes?: number) =>
      out.push({ staffId: person.id, day, code, ...(minutes ? { minutes } : {}) })
    let weekMinutes = 0
    let ramadanDays = 0
    for (const day of days) {
      const today = inWeek.filter((s) => s.day === day)
      const dayMinutes = today.reduce((sum, s) => sum + shiftMinutes(s.from, s.to, s.breakMinutes), 0)
      weekMinutes += dayMinutes
      if (context.isRamadan(day)) ramadanDays += 1
      if (today.length === 0) continue
      if (day < person.startDate || (person.endDate && day > person.endDate)) add(day, 'not_employed')
      if (context.onLeave(person.id, day)) add(day, 'on_leave')
      if (person.healthCardExpiresOn && person.healthCardExpiresOn < day) add(day, 'health_card')
      const ramadan = context.isRamadan(day)
      const limit =
        Math.min(person.dailyHours * 60, rules.dailyMinutes) - (ramadan ? rules.ramadanReductionMinutes : 0)
      if (dayMinutes > limit) add(day, ramadan ? 'ramadan_hours' : 'over_day', dayMinutes - limit)
      if (dayMinutes > limit + rules.maxOvertimeMinutes) {
        add(day, 'overtime_limit', dayMinutes - limit - rules.maxOvertimeMinutes)
      }
      const age = person.birthDate ? ageOn(person.birthDate, day) : null
      if (age !== null && age < JUVENILE.adultAge) {
        const night = today.some(
          (s) => minutesInWindow(span(s.from, s.to), JUVENILE.nightFrom, JUVENILE.nightTo) > 0,
        )
        if (night || dayMinutes > JUVENILE.dailyMinutes) add(day, 'juvenile')
        if (weekday(day) === person.restDay || context.holidays?.has(day)) add(day, 'juvenile_day')
      }
      for (const shift of today) {
        const [from, to] = span(shift.from, shift.to)
        if (to - from > rules.breakAfterMinutes && shift.breakMinutes < rules.breakMinutes)
          add(day, 'no_break')
        if (
          context.alcoholBranch &&
          (shift.job === 'bartender' ||
            (context.abuDhabi && (ALCOHOL_JOBS as readonly string[]).includes(shift.job))) &&
          age !== null &&
          age < ALCOHOL_SERVICE_AGE.age
        ) {
          add(day, 'alcohol_age')
        }
        // Abu Dhabi: alcohol is served by trained staff.
        if (
          context.alcoholBranch &&
          context.abuDhabi &&
          (shift.job === 'bartender' || shift.job === 'waiter') &&
          person.alcoholTrainedUntil !== undefined &&
          (person.alcoholTrainedUntil === null || person.alcoholTrainedUntil < day)
        ) {
          add(day, 'alcohol_training')
        }
        const date = day.slice(5)
        if (
          (person.outdoor || shift.job === 'driver') &&
          date >= OUTDOOR_MIDDAY_BAN.from &&
          date <= OUTDOOR_MIDDAY_BAN.to &&
          minutesInWindow([from, to], OUTDOOR_MIDDAY_BAN.start, OUTDOOR_MIDDAY_BAN.end) > 0
        ) {
          add(day, 'midday_ban')
        }
      }
      const spans = today.map((s) => span(s.from, s.to))
      if (spans.some((a, i) => spans.some((b, j) => i < j && overlap(a, b) > 0))) add(day, 'overlap')
    }
    // Any three weeks that end in this week.
    for (const day of days) {
      const from = addDays(day, -20)
      const worked = mine
        .filter((s) => s.day >= from && s.day <= day)
        .reduce((sum, s) => sum + shiftMinutes(s.from, s.to, s.breakMinutes), 0)
      if (worked > rules.threeWeekMinutes) {
        add(day, 'over_3_weeks', worked - rules.threeWeekMinutes)
        break
      }
    }
    const weekLimit = rules.weeklyMinutes - Math.min(ramadanDays, 6) * rules.ramadanReductionMinutes
    if (weekMinutes > weekLimit) add(week, 'over_week', weekMinutes - weekLimit)
    const worked = new Set(mine.map((s) => s.day))
    const seventh = days.find((day) => [0, 1, 2, 3, 4, 5, 6].every((back) => worked.has(addDays(day, -back))))
    if (seventh) add(seventh, 'no_rest_day')
  }
  return out
}

/** Hours of a day where fewer people of a job are planned than the branch needs. */
export function shortHours(day: string, needs: readonly Need[], shifts: readonly RotaShift[]) {
  const short: { hour: number; job: Need['job']; missing: number }[] = []
  for (const need of needs.filter((n) => n.weekday === weekday(day))) {
    for (let hour = need.from; hour < need.to; hour++) {
      const planned = shifts.filter((s) => {
        if (s.day !== day || s.job !== need.job || !s.staffId) return false
        return overlap(span(s.from, s.to), [hour * 60, hour * 60 + 60]) >= 30
      }).length
      if (planned < need.count) short.push({ hour, job: need.job, missing: need.count - planned })
    }
  }
  return short.sort((a, b) => a.hour - b.hour)
}

/** What a shift costs in wages: the monthly wage spread over the year's contracted hours. */
export function shiftCost(monthlyWageFils: Fils, weeklyHours: number, minutes: number): Fils {
  return Number(roundDiv(BigInt(monthlyWageFils) * 12n * BigInt(minutes), 52n * BigInt(weeklyHours) * 60n))
}
