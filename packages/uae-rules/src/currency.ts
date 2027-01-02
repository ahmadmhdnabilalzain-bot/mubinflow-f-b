import type { Dated } from './rule.ts'

/** What one US dollar is worth in dirhams, in millionths. */
export interface UsdPeg extends Dated {
  aedMicrosPerUsd: number
}

export const USD_PEG: UsdPeg = {
  validFrom: '1997-11-01',
  aedMicrosPerUsd: 3_672_500,
  source: 'UAE Central Bank peg, as reported by The National, 22 November 2024',
  confidence: 'reported',
}
