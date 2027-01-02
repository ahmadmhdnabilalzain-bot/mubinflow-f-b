import type { Emirate, TrainingCourse } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { IN_CHARGE_GRACE, requirement } from '@mubinflow/uae-rules'
import { span } from './time.ts'

/** The rule that asks each emirate for a certified person in charge of food safety. */
const PERSON_IN_CHARGE: Partial<Record<Emirate, string>> = {
  DXB: 'pic_dxb',
  RAK: 'fsi_rak',
  AJM: 'supervisor_ajm',
}

export const needsPersonInCharge = (emirate: Emirate): boolean => emirate in PERSON_IN_CHARGE

/** Which rule a course satisfies, for suggesting when it runs out. */
const RULE_OF: Partial<Record<TrainingCourse, string>> = {
  basic_food_safety: 'basic_training_dxb',
  person_in_charge: 'pic_dxb',
  good_hygiene: 'ghp_shj',
}

export const usualMonths = (): { course: TrainingCourse; months: number }[] =>
  Object.entries(RULE_OF).flatMap(([course, key]) => {
    const months = requirement(key)?.renewMonths
    return months ? [{ course: course as TrainingCourse, months }] : []
  })

export const isExpired = (expiresOn: string | null, day: string): boolean => !!expiresOn && expiresOn < day

/** The certificate that counts: the one that lasts longest. One without an end date lasts for ever. */
export function longestLasting<C extends { expiresOn: string | null }>(certificates: readonly C[]): C | null {
  let best: C | null = null
  for (const c of certificates) {
    if (!best) best = c
    else if (best.expiresOn !== null && (c.expiresOn === null || c.expiresOn > best.expiresOn)) best = c
  }
  return best
}

/** Minutes of planned work that no certified person in charge is there for, counting each minute once. */
export function minutesWithoutInCharge(
  shifts: readonly { from: string; to: string; certified: boolean }[],
): number {
  const times = shifts.map((s) => ({ span: span(s.from, s.to), certified: s.certified }))
  const edges = [...new Set(times.flatMap((t) => t.span))].sort((a, b) => a - b)
  let uncovered = 0
  for (let i = 1; i < edges.length; i++) {
    const [from, to] = [edges[i - 1] as number, edges[i] as number]
    const on = times.filter((t) => t.span[0] <= from && t.span[1] >= to)
    if (on.length > 0 && !on.some((t) => t.certified)) uncovered += to - from
  }
  return uncovered
}

/** A handover of a quarter of an hour is not a shift without anybody in charge. */
export const IN_CHARGE_SLACK_MINUTES = 30

/** When a certified person left and nobody certified works here: the days the emirate gives to put that right. */
export function inChargeGrace(
  emirate: Emirate,
  leftOn: string | null,
  day: string,
): { replaceBy: string; certifyBy: string } | null {
  if (!leftOn || leftOn >= day || !IN_CHARGE_GRACE.emirates.includes(emirate)) return null
  const certifyBy = addDays(leftOn, IN_CHARGE_GRACE.certifyWithinDays)
  if (day > certifyBy) return null
  return { replaceBy: addDays(leftOn, IN_CHARGE_GRACE.replaceWithinDays), certifyBy }
}
