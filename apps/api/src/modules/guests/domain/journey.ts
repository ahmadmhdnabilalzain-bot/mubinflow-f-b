import { addDays, daysBetween } from '@mubinflow/core'

/** The three weeks after a first visit, which decide whether somebody becomes a regular: three visits in them. */
export const JOURNEY_DAYS = 21
export const VISITS_TO_STAY = 3

export interface Journey {
  firstVisit: string
  lastVisit: string
  /** Visit days inside the three weeks, the first one included. */
  visits: number
  /** made_it: a third visit in time. missed: the weeks passed without one. */
  state: 'on_the_way' | 'made_it' | 'missed'
  /** Days left to come a third time, today included. Zero once decided. */
  daysLeft: number
}

/** Null for somebody who never visited. Days are YYYY-MM-DD. */
export function journeyOf(visitDays: readonly string[], today: string): Journey | null {
  const days = [...new Set(visitDays)].sort()
  const firstVisit = days[0]
  if (!firstVisit) return null
  const end = addDays(firstVisit, JOURNEY_DAYS)
  const inside = days.filter((day) => day <= end)
  const made = inside.length >= VISITS_TO_STAY
  const state = made ? 'made_it' : today > end ? 'missed' : 'on_the_way'
  return {
    firstVisit,
    lastVisit: inside.at(-1) ?? firstVisit,
    visits: inside.length,
    state,
    daysLeft: state === 'on_the_way' ? daysBetween(today, end) + 1 : 0,
  }
}
