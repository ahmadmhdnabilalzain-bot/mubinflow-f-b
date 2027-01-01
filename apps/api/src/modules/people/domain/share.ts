import { allocate, type Fils } from '@mubinflow/core'

export interface Sharer {
  staffId: string
  minutes: number
  points: number
}

/**
 * Splits a branch's tip or service charge pool. People with no points are not in the pool.
 * Returns null when nobody qualifies, so the money is not silently lost.
 */
export function sharePool(
  poolFils: Fils,
  sharers: readonly Sharer[],
  by: 'equal' | 'hours' | 'points',
): Map<string, Fils> | null {
  const inPool = sharers.filter((s) => s.points > 0 && s.minutes > 0)
  if (poolFils <= 0) return new Map()
  if (inPool.length === 0) return null
  const parts = allocate(
    poolFils,
    inPool.map((s) => (by === 'equal' ? 1 : by === 'hours' ? s.minutes : s.points * s.minutes)),
  )
  return new Map(inPool.map((s, i) => [s.staffId, parts[i] ?? 0]))
}
