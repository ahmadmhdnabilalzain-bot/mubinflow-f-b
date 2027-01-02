import type { Emirate, TrainingCourse } from '@mubinflow/contracts'
import { requirement } from '@mubinflow/uae-rules'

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
