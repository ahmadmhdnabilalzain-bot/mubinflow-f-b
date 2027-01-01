import type { AvailabilityState } from '@mubinflow/contracts'
import { addDays, businessDay } from '@mubinflow/core'

export interface AvailabilityRow {
  soldOut: boolean
  remaining: number | null
  until: string | null
}

export const AVAILABLE: AvailabilityState = {
  status: 'available',
  remaining: null,
  until: null,
  byStock: false,
}

export const isOver = (row: { until: string | null }, now: Date) =>
  row.until !== null && Date.parse(row.until) <= now.getTime()

/** What guests and staff see, from what people switched and what stock says. */
export function stateOf(row: AvailabilityRow | undefined, stockOut: boolean, now: Date): AvailabilityState {
  const current = row && !isOver(row, now) ? row : undefined
  const byHand = current && (current.soldOut || current.remaining === 0)
  if (byHand) {
    return { status: 'sold_out', remaining: current.remaining, until: current.until, byStock: false }
  }
  if (stockOut) return { status: 'sold_out', remaining: null, until: null, byStock: true }
  if (current && current.remaining !== null) {
    return { status: 'counting', remaining: current.remaining, until: current.until, byStock: false }
  }
  return AVAILABLE
}

/** When "sold out for today" ends: the moment the branch's business day closes. */
export function endOfBusinessDay(now: Date, closingHour: number): string {
  const day = addDays(businessDay(now, closingHour), 1)
  return new Date(`${day}T${String(closingHour).padStart(2, '0')}:00:00+04:00`).toISOString()
}

/** Whole portions a quantity takes from a countdown. Half a portion still uses up one. */
export const portions = (qtyMilli: number) => Math.ceil(qtyMilli / 1_000)
