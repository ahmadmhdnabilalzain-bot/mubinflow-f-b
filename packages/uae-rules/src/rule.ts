/** How sure we are. official: read in the legal text. reported: from a secondary source. unclear: sources disagree. */
export type Confidence = 'official' | 'reported' | 'unclear'

/** Every number from the law carries where it comes from and from when it applies. */
export interface Dated {
  validFrom: string
  /** Last day it applied. Leave out while it is in force. */
  validTo?: string
  source: string
  confidence: Confidence
}

/** The rule in force on a day. */
export function inForce<T extends Dated>(rules: readonly T[], day: string): T | undefined {
  return rules.find((r) => r.validFrom <= day && (!r.validTo || r.validTo >= day))
}
