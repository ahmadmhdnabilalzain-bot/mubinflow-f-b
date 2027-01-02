import { type Fils, roundDiv } from '@mubinflow/core'

/** Somebody who clocked in today, with what their month costs and how long they have worked. */
export interface AtWork {
  job: string
  /** Basic wage and allowances of a month. */
  wageFils: Fils
  basicFils: Fils
  dailyMinutes: number
  workedMinutes: number
  /** Still clocked in. */
  working: boolean
}

export interface WagesTonight {
  /** What the hours worked so far have cost. */
  soFarFils: Fils
  /** What the day costs for those who came: their normal day, worked or not. */
  dayFils: Fils
  /** The one going home that would save the most extra time. Never done for anybody: a person decides. */
  sendHome: { job: string; at: Date; savesFils: Fils } | null
}

const share = (amount: Fils, part: number, whole: number): Fils =>
  Number(roundDiv(BigInt(amount) * BigInt(part), BigInt(whole)))

/** A saving smaller than this is not worth a word. */
const WORTH_SAYING = 500

export function wagesTonight(
  people: readonly AtWork[],
  now: Date,
  /** When the venue usually stops selling tonight. Without it nothing can be said about going home. */
  close: Date | null,
  rules: { dayDivisor: number; overtimeRateBp: number },
): WagesTonight {
  let soFarFils = 0
  let dayFils = 0
  let sendHome: WagesTonight['sendHome'] = null
  for (const person of people) {
    const day = share(person.wageFils, 1, rules.dayDivisor)
    dayFils += day
    // Extra time is paid on the basic wage by the minute, with the legal premium.
    const extra = (minutes: number) =>
      share(person.basicFils, minutes * rules.overtimeRateBp, rules.dayDivisor * person.dailyMinutes * 10_000)
    soFarFils += share(day, Math.min(person.workedMinutes, person.dailyMinutes), person.dailyMinutes)
    soFarFils += extra(Math.max(0, person.workedMinutes - person.dailyMinutes))
    if (!person.working || !close) continue
    const at = new Date(now.getTime() + Math.max(0, person.dailyMinutes - person.workedMinutes) * 60_000)
    const saved = extra(Math.floor((close.getTime() - at.getTime()) / 60_000))
    if (saved >= WORTH_SAYING && saved > (sendHome?.savesFils ?? 0)) {
      sendHome = { job: person.job, at, savesFils: saved }
    }
  }
  return { soFarFils, dayFils, sendHome }
}
