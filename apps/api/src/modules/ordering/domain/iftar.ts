import type { Emirate, IftarOrder, KitchenState } from '@mubinflow/contracts'
import { type Point, sunsetAt, UAE_OFFSET_MINUTES } from '@mubinflow/core'

const MINUTE = 60_000

/** The middle of each emirate's main town: a minute or two off at its edges, until the venue says where it is. */
export const EMIRATE_CENTRES: Record<Emirate, Point> = {
  AUH: { lat: 24.4539, lng: 54.3773 },
  DXB: { lat: 25.2048, lng: 55.2708 },
  SHJ: { lat: 25.3463, lng: 55.4209 },
  AJM: { lat: 25.4052, lng: 55.5136 },
  UAQ: { lat: 25.5647, lng: 55.5552 },
  RAK: { lat: 25.8007, lng: 55.9762 },
  FUJ: { lat: 25.1288, lng: 56.3265 },
}

export interface Maghrib {
  at: Date
  source: 'official' | 'calculated'
}

/** Maghrib of a calendar day: the time typed in, else the sunset of the place. */
export function maghribOf(date: string, place: Point, official: Record<string, string>): Maghrib | null {
  const typed = official[date]
  if (typed) {
    return {
      at: new Date(Date.parse(`${date}T${typed}:00Z`) - UAE_OFFSET_MINUTES * MINUTE),
      source: 'official',
    }
  }
  const set = sunsetAt(date, place)
  return set ? { at: set, source: 'calculated' } : null
}

/** The kitchen has it ready this early, so that it can be carried out. */
export const readyBy = (maghrib: Date, runMinutes: number) =>
  new Date(maghrib.getTime() - runMinutes * MINUTE)

/** When a held ticket goes to the kitchen: its slowest dish's time before it must be ready, or the usual notice. */
export function releaseAtFor(ready: Date, prepMinutes: number | null, usualLeadMinutes: number): Date {
  return new Date(ready.getTime() - Math.max(usualLeadMinutes, prepMinutes ?? 0) * MINUTE)
}

/** How far an order is: as far as its slowest ticket. */
export function iftarState(states: readonly KitchenState[]): IftarOrder['state'] {
  if (states.includes('new')) return 'waiting'
  if (states.includes('preparing')) return 'cooking'
  if (states.includes('held')) return 'held'
  return states.includes('ready') ? 'ready' : 'served'
}
