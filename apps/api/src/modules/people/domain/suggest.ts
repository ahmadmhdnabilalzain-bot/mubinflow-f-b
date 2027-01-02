import type { Job, SuggestedShift } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import {
  ALCOHOL_JOBS,
  ALCOHOL_SERVICE_AGE,
  JUVENILE,
  type LabourRules,
  OUTDOOR_MIDDAY_BAN,
} from '@mubinflow/uae-rules'
import { ageOn, minutesInWindow, overlap, shiftMinutes, span, toHhmm, weekday } from './time.ts'

/**
 * Proposes shifts for the hours of a week where fewer people are planned than the guests need. It never breaks a
 * labour rule to fill an hour: what nobody may work stays as an open shift.
 */

/** Guests in the house, hour by hour. An hour after midnight counts on from 24. */
export type Load = ReadonlyMap<number, number>

export interface Candidate {
  id: string
  job: string
  startDate: string
  endDate: string | null
  restDay: number
  dailyHours: number
  weeklyHours: number
  birthDate: string | null
  outdoor: boolean
  healthCardExpiresOn: string | null
}

export interface Planned {
  staffId: string | null
  day: string
  from: string
  to: string
  breakMinutes: number
  job: string
}

export interface NeedRow {
  weekday: number
  from: number
  to: number
  job: string
  count: number
}

export interface SuggestInput {
  week: string
  days: { date: string; load: Load }[]
  needs: readonly NeedRow[]
  /** Jobs whose number follows the guests, with how many guests one person serves. */
  follow: readonly { job: Job; guestsPerPerson: number }[]
  staff: readonly Candidate[]
  /** Already planned, from six days before the week, so rest days and week totals are seen. */
  planned: readonly Planned[]
  rules: LabourRules
  isRamadan: (day: string) => boolean
  onLeave: (staffId: string, day: string) => boolean
  alcoholBranch: boolean
  abuDhabi?: boolean
}

const SHORTEST = 4 * 60
const LONGEST = 9 * 60

/** How many of each job an hour needs: the manager's own numbers, or more when the house is full. */
function required(input: SuggestInput, date: string, load: Load): Map<Job, Map<number, number>> {
  const out = new Map<Job, Map<number, number>>()
  const raise = (job: Job, hour: number, count: number) => {
    const hours = out.get(job) ?? new Map<number, number>()
    hours.set(hour, Math.max(hours.get(hour) ?? 0, count))
    out.set(job, hours)
  }
  for (const need of input.needs.filter((n) => n.weekday === weekday(date))) {
    for (let hour = need.from; hour < need.to; hour++) raise(need.job as Job, hour, need.count)
  }
  for (const { job, guestsPerPerson } of input.follow) {
    // A job nobody here does is not invented.
    if (!input.staff.some((s) => s.job === job)) continue
    for (const [hour, guests] of load) {
      if (guests > 0) raise(job, hour, Math.ceil(guests / guestsPerPerson))
    }
  }
  return out
}

const covers = (shift: { from: string; to: string }, hour: number) =>
  overlap(span(shift.from, shift.to), [hour * 60, hour * 60 + 60]) >= 30

/** The minutes this person may still take on that day, as a shift from `start`, or 0. */
function room(
  input: SuggestInput,
  person: Candidate,
  job: Job,
  date: string,
  start: number,
  end: number,
): number {
  const { rules } = input
  const theirs = input.planned.filter((s) => s.staffId === person.id)
  if (person.job !== job) return 0
  if (date < person.startDate || (person.endDate && date > person.endDate)) return 0
  if (weekday(date) === person.restDay || input.onLeave(person.id, date)) return 0
  if (theirs.some((s) => s.day === date)) return 0
  if (person.healthCardExpiresOn && person.healthCardExpiresOn < date) return 0
  // Seven days in a row is never proposed.
  const worked = new Set(theirs.map((s) => s.day))
  const run = (step: number) => {
    let n = 0
    while (worked.has(addDays(date, step * (n + 1)))) n += 1
    return n
  }
  if (run(-1) + run(1) + 1 > 6) return 0

  const age = person.birthDate ? ageOn(person.birthDate, date) : null
  const juvenile = age !== null && age < JUVENILE.adultAge
  if (juvenile && minutesInWindow([start, end], JUVENILE.nightFrom, JUVENILE.nightTo) > 0) return 0
  const drink = job === 'bartender' || (input.abuDhabi && (ALCOHOL_JOBS as readonly string[]).includes(job))
  if (input.alcoholBranch && drink && age !== null && age < ALCOHOL_SERVICE_AGE.age) return 0
  const monthDay = date.slice(5)
  if (
    (person.outdoor || job === 'driver') &&
    monthDay >= OUTDOOR_MIDDAY_BAN.from &&
    monthDay <= OUTDOOR_MIDDAY_BAN.to &&
    minutesInWindow([start, end], OUTDOOR_MIDDAY_BAN.start, OUTDOOR_MIDDAY_BAN.end) > 0
  ) {
    return 0
  }

  const ramadan = input.isRamadan(date) ? rules.ramadanReductionMinutes : 0
  const day =
    Math.min(person.dailyHours * 60, juvenile ? JUVENILE.dailyMinutes : rules.dailyMinutes) - ramadan
  const week = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(input.week, i))
  const planned = theirs
    .filter((s) => week.includes(s.day))
    .reduce((sum, s) => sum + shiftMinutes(s.from, s.to, s.breakMinutes), 0)
  const ramadanDays = week.filter(input.isRamadan).length
  const limit = Math.min(
    person.weeklyHours * 60,
    rules.weeklyMinutes - Math.min(ramadanDays, 6) * rules.ramadanReductionMinutes,
  )
  const since = addDays(date, -20)
  const threeWeeks = theirs
    .filter((s) => s.day >= since && s.day <= date)
    .reduce((sum, s) => sum + shiftMinutes(s.from, s.to, s.breakMinutes), 0)
  return Math.max(0, Math.min(day, limit - planned, rules.threeWeekMinutes - threeWeeks))
}

const breakFor = (input: SuggestInput, length: number) =>
  length > input.rules.breakAfterMinutes ? input.rules.breakMinutes : 0

export function suggestShifts(input: SuggestInput): SuggestedShift[] {
  const planned: Planned[] = [...input.planned]
  const working = { ...input, planned }
  const out: SuggestedShift[] = []
  for (const { date, load } of input.days) {
    for (const [job, hours] of required(working, date, load)) {
      const short = (hour: number) =>
        (hours.get(hour) ?? 0) -
        planned.filter((s) => s.day === date && s.job === job && covers(s, hour)).length
      const ordered = [...hours.keys()].sort((a, b) => a - b)
      // Each round adds one shift over the first short hour, so the loop ends.
      for (let round = 0; round < 60; round++) {
        const first = ordered.find((h) => short(h) > 0)
        if (first === undefined) break
        let last = first
        while (short(last + 1) > 0) last += 1
        const end = Math.min((last + 1) * 60, first * 60 + LONGEST)
        const length = Math.max(SHORTEST, end - first * 60)
        // A short stretch at closing starts earlier, so nobody comes in for an hour.
        const dayStart = (ordered[0] ?? first) * 60
        const start = Math.max(dayStart, Math.min(first * 60, Math.max(end, dayStart + length) - length))

        const choice = pick(working, job, date, start, length)
        const shift: SuggestedShift = {
          staffId: choice?.id ?? null,
          day: date,
          from: toHhmm(start),
          to: toHhmm(start + (choice?.length ?? length)),
          breakMinutes: breakFor(input, choice?.length ?? length),
          job,
        }
        out.push(shift)
        planned.push(shift)
      }
    }
  }
  return out
}

/** Whoever has worked least this week and may take the shift, and how long they may stay. */
function pick(input: SuggestInput, job: Job, date: string, start: number, wanted: number) {
  const load = (id: string) =>
    input.planned
      .filter((s) => s.staffId === id && s.day >= input.week)
      .reduce((sum, s) => sum + shiftMinutes(s.from, s.to, s.breakMinutes), 0)
  const options = input.staff.flatMap((person) => {
    const working = room(input, person, job, date, start, start + wanted)
    const pause = breakFor(input, Math.min(wanted, working + input.rules.breakMinutes))
    const length = Math.min(wanted, working + pause)
    return working > 0 && length - breakFor(input, length) <= working && length >= SHORTEST
      ? [{ id: person.id, length }]
      : []
  })
  return options.sort((a, b) => b.length - a.length || load(a.id) - load(b.id) || a.id.localeCompare(b.id))[0]
}
