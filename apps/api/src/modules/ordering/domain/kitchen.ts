import type { KitchenState, PrepArea } from '@mubinflow/contracts'

export interface StationAreas {
  id: string
  areas: readonly string[]
  /** Dishes with pork are made here, apart from the rest. */
  takesPork?: boolean | undefined
}

/**
 * Which station makes a dish: for a dish with pork the station kept for pork, otherwise the one that lists its
 * preparation area, otherwise the first one that is not kept for pork. Null when the branch set up no stations,
 * which means one kitchen for everything.
 */
export function stationFor(area: PrepArea, stations: readonly StationAreas[], pork = false): string | null {
  const station =
    (pork ? stations.find((s) => s.takesPork) : undefined) ??
    stations.find((s) => s.areas.includes(area)) ??
    stations.find((s) => !s.takesPork) ??
    stations[0]
  return station?.id ?? null
}

/** Made at a counter that pours: a drink is never kept back for the food. */
export const isDrink = (area: string) => area === 'bar' || area === 'coffee' || area === 'none'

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

/**
 * When to start each dish of one ticket, in minutes after the first, so that all are ready at the same moment. A dish
 * with no cooking time of its own is left to the cook. With fewer than two timed dishes there is nothing to line up.
 */
export function startDelays(minutes: readonly (number | null)[]): (number | null)[] {
  const timed = minutes.filter((m): m is number => m !== null && m > 0)
  if (timed.length < 2) return minutes.map(() => null)
  const longest = Math.max(...timed)
  return minutes.map((m) => (m !== null && m > 0 ? longest - m : null))
}
