import type { GuestPlan } from '@mubinflow/contracts'

type Candidate = Pick<GuestPlan['tables'][number], 'id' | 'status' | 'features' | 'price'>

const minimum = (t: Candidate) => t.price?.minSpendFils ?? 0

/**
 * A table worth offering instead of the one taken: free, with a view the taken one lacks, and for a higher minimum
 * spend. The smallest step up is offered, so that it is an offer and not a push.
 */
export function betterTable<T extends Candidate>(tables: readonly T[], takenId: string | null): T | null {
  const taken = tables.find((t) => t.id === takenId)
  if (!taken || taken.features.includes('view')) return null
  const better = tables.filter(
    (t) => t.status === 'free' && t.features.includes('view') && minimum(t) > minimum(taken),
  )
  return better.toSorted((a, b) => minimum(a) - minimum(b))[0] ?? null
}
