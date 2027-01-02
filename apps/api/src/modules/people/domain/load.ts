import type { Load } from './suggest.ts'

export interface PastSale {
  day: string
  /** Local time of payment, 0 to 23. */
  hour: number
  covers: number | null
}

export interface Booking {
  /** Minutes after midnight of the business day, past 24 hours for the night. */
  minutes: number
  party: number
}

/** A bill without a number of guests counts as this many. */
const USUAL_COVERS = 2

/**
 * How many guests to expect in the house in each hour of one day. Past payments of the same weekday show when people
 * were here: someone who pays at nine was at the table from eight. Bookings already made raise the expectation.
 */
export function expectedLoad(
  sales: readonly PastSale[],
  historyDays: readonly string[],
  bookings: readonly Booking[],
  closingHour: number,
): Load {
  const usual = new Map<number, number>()
  const weeks = historyDays.filter((day) => sales.some((s) => s.day === day))
  for (const sale of sales) {
    if (!weeks.includes(sale.day)) continue
    const hour = sale.hour < closingHour ? sale.hour + 24 : sale.hour
    const guests = sale.covers ?? USUAL_COVERS
    for (const h of [hour - 1, hour]) usual.set(h, (usual.get(h) ?? 0) + guests / weeks.length)
  }
  const booked = new Map<number, number>()
  for (const booking of bookings) {
    const hour = Math.floor(booking.minutes / 60)
    for (const h of [hour, hour + 1]) booked.set(h, (booked.get(h) ?? 0) + booking.party)
  }
  const out = new Map<number, number>()
  for (const hour of new Set([...usual.keys(), ...booked.keys()])) {
    if (hour >= 0) out.set(hour, Math.round(Math.max(usual.get(hour) ?? 0, booked.get(hour) ?? 0)))
  }
  return out
}
