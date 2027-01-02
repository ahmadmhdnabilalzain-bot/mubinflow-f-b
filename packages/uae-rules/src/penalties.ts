import type { Dated } from './rule.ts'

/** What breaking the food safety law can cost. Federal Law 10 of 2015, research 02 §3 FS11. */
export interface PenaltyRule extends Dated {
  breach: 'harmful_food' | 'technical_rules' | 'unpermitted_pork_alcohol'
  fineFromAed?: number
  fineToAed?: number
  prisonFromMonths?: number
}

const LAW = { validFrom: '2015-01-01', source: 'Federal Law 10 of 2015 (research 02, §3 FS11)' } as const

export const FOOD_PENALTIES: readonly PenaltyRule[] = [
  { breach: 'harmful_food', fineFromAed: 100_000, prisonFromMonths: 3, confidence: 'official', ...LAW },
  { breach: 'technical_rules', fineFromAed: 10_000, fineToAed: 100_000, confidence: 'official', ...LAW },
  { breach: 'unpermitted_pork_alcohol', fineToAed: 500_000, confidence: 'reported', ...LAW },
]

export const foodPenalty = (breach: PenaltyRule['breach']): PenaltyRule =>
  FOOD_PENALTIES.find((p) => p.breach === breach) as PenaltyRule
