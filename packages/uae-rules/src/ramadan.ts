import type { Emirate } from '@mubinflow/contracts'
import type { Dated } from './rule.ts'
import { RAMADAN_AND_EID } from './seasons.ts'

/**
 * What changes in Ramadan where the authority announces it every year. The software applies nothing until the
 * venue has typed the dates and hours from that year's circular.
 */
export interface RamadanRule extends Dated {
  ask: 'no_live_music' | 'no_daytime_dine_in' | 'nightclubs_closed'
  emirate: Emirate
}

export const RAMADAN_RULES: readonly RamadanRule[] = [
  {
    ask: 'no_live_music',
    emirate: 'DXB',
    validFrom: '2019-01-01',
    source: 'Past practice: nightclubs close and only background music plays (research 02, §9 A8)',
    confidence: 'unclear',
  },
  {
    ask: 'nightclubs_closed',
    emirate: 'DXB',
    validFrom: '2019-01-01',
    source: 'Past practice only: nightclubs close in Ramadan (research 02, §9 A8)',
    confidence: 'unclear',
  },
  {
    ask: 'no_daytime_dine_in',
    emirate: 'SHJ',
    validFrom: '2019-01-01',
    source: 'Sharjah Municipality permits of 2026: no dine-in by day (research 02, §9)',
    confidence: 'official',
  },
]

export const ramadanAsks = (emirate: Emirate): RamadanRule['ask'][] =>
  RAMADAN_RULES.filter((r) => r.emirate === emirate).map((r) => r.ask)

/** The coming or running Ramadan by estimate, once it is near enough to ask for its circular. */
export function ramadanToConfirm(day: string, daysAhead = 45) {
  const soon = new Date(Date.parse(`${day}T00:00:00Z`) + daysAhead * 86_400_000).toISOString().slice(0, 10)
  return RAMADAN_AND_EID.find((s) => s.validFrom <= soon && s.validTo >= day)
}
