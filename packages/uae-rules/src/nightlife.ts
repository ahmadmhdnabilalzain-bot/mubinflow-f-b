/** Who may come into a venue that sells alcohol at night, by emirate. */
import { type Dated, inForce } from './rule.ts'
import { SERVING } from './safety.ts'

const R = 'docs/research/02-uae-food-safety-licensing-labour-privacy.md'

export type NightEmirate = 'AUH' | 'DXB' | 'SHJ' | 'AJM' | 'UAQ' | 'RAK' | 'FUJ'

export interface DoorAge extends Dated {
  /** Empty: every emirate. */
  emirates: readonly NightEmirate[]
  minAge: number
}

export const DOOR_AGE: readonly DoorAge[] = [
  {
    emirates: [],
    minAge: SERVING.alcohol.minAge,
    validFrom: '2022-01-02',
    source: `${R} §9 A1, A2; Federal Decree-Law 31 of 2021; DCT manual 2024 for Abu Dhabi`,
    confidence: 'official',
  },
  {
    emirates: ['RAK'],
    minAge: 18,
    validFrom: '2026-01-01',
    source: `${R} §9 A2: RAK is reported as 18 since 2026, the circular has not been seen`,
    confidence: 'unclear',
  },
]

/**
 * The youngest guest a venue with alcohol may let in. An uncertain lower age is only used when the owner
 * confirms it (a setting that asks), otherwise the higher federal age applies.
 */
export function doorAge(emirate: NightEmirate, day: string, confirmedLower = false): number {
  const own = inForce(
    DOOR_AGE.filter((r) => r.emirates.includes(emirate)),
    day,
  )
  if (own && (own.confidence !== 'unclear' || confirmedLower)) return own.minAge
  return (
    inForce(
      DOOR_AGE.filter((r) => r.emirates.length === 0),
      day,
    )?.minAge ?? SERVING.alcohol.minAge
  )
}

/** Abu Dhabi: people in UAE or GCC national dress are not admitted to bars or nightclubs serving alcohol. */
export const NATIONAL_DRESS = {
  emirates: ['AUH'] as readonly NightEmirate[],
  validFrom: '2024-01-01',
  source: `${R} §4 T3: DCT manual 2024`,
  confidence: 'official' as const,
}

export const noNationalDress = (emirate: NightEmirate, day: string): boolean =>
  NATIONAL_DRESS.emirates.includes(emirate) && day >= NATIONAL_DRESS.validFrom
