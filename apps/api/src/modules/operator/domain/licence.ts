import { addDays } from '@mubinflow/core'
import type { AccountFacts, Standing } from './account.ts'

/** How long a server goes on without hearing from the seller. */
export const LICENCE = {
  /** A licence is good this long from the day it was written. Connected servers get a new one every day. */
  days: 90,
  /** Warned from this many days before it runs out. */
  notice: 60,
  /** After it ran out, the office waits this long. Selling never stops because a connection is missing. */
  grace: 30,
} as const

/** What the signature covers. */
export interface LicenceBody {
  companyId: string
  branchId: string
  issuedAt: string
  validUntil: string
  /** null: nobody charges this company. */
  facts: AccountFacts | null
  features: string[]
}

/** An old licence adds a warning, and in the end limits the office. It never stops selling by itself. */
export function withLicenceAge(standing: Standing, validUntil: string, today: string): Standing {
  const limitedOn = addDays(validUntil, LICENCE.grace + 1)
  if (today >= limitedOn) {
    return standing.level === 'full' ? { ...standing, level: 'limited', reason: 'licence_old' } : standing
  }
  if (today > addDays(validUntil, -LICENCE.notice)) {
    return { ...standing, warnings: [...standing.warnings, { code: 'licence_old', on: limitedOn }] }
  }
  return standing
}
