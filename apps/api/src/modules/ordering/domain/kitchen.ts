import type { KitchenState, PrepArea } from '@mubinflow/contracts'

export interface StationAreas {
  id: string
  areas: readonly string[]
}

/**
 * Which station makes a dish: the one that lists its preparation area, otherwise the first one. Null when the
 * branch set up no stations, which means one kitchen for everything.
 */
export function stationFor(area: PrepArea, stations: readonly StationAreas[]): string | null {
  return (stations.find((s) => s.areas.includes(area)) ?? stations[0])?.id ?? null
}

const NEXT: Record<KitchenState, KitchenState | null> = {
  held: null,
  new: 'preparing',
  preparing: 'ready',
  ready: 'served',
  served: null,
}
export const nextState = (state: KitchenState) => NEXT[state]

const ORDER: readonly KitchenState[] = ['held', 'new', 'preparing', 'ready', 'served']

/** A line made in several places is only as far as its slowest part. */
export function lineState(states: readonly KitchenState[]): KitchenState | null {
  return states.reduce<KitchenState | null>(
    (worst, s) => (worst === null || ORDER.indexOf(s) < ORDER.indexOf(worst) ? s : worst),
    null,
  )
}

/** When a ticket becomes late: after the slowest dish's own time, or the branch's usual one. */
export function dueBy(firedAt: string, prepMinutes: number | null, usualMinutes: number): string {
  return new Date(Date.parse(firedAt) + (prepMinutes ?? usualMinutes) * 60_000).toISOString()
}
