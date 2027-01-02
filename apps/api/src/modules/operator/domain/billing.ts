import { addDays, applyRate } from '@mubinflow/core'

/** Days to pay an invoice. */
export const PAYMENT_DAYS = 14

/** The same day some months on, or the last day of that month when it has no such day. */
export function addMonths(date: string, months: number): string {
  const [year = 0, month = 0, day = 0] = date.split('-').map(Number)
  const first = new Date(Date.UTC(year, month - 1 + months, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(day, last))
  return first.toISOString().slice(0, 10)
}

export const periodEnd = (start: string, period: 'month' | 'year'): string =>
  addDays(addMonths(start, period === 'year' ? 12 : 1), -1)

export interface BilledBranch {
  id: string
  name: string
  nameAr: string | null
  venueTypes: readonly string[]
  /** A branch that is closed for a while, or the whole company paused. */
  paused: boolean
}

export interface ChargeLine {
  branch: BilledBranch
  code: string
  fils: number
}

/** The night-time add-on is only for places that work at night. */
const NIGHT_VENUES = ['bar', 'lounge', 'nightclub']

/** One line per branch and part of the subscription. A paused branch pays the pause share. */
export function chargeLines(
  price: readonly { code: string; fils: number }[],
  branches: readonly BilledBranch[],
  pausePercent: number,
): ChargeLine[] {
  return branches.flatMap((branch) =>
    price
      .filter((p) => p.code !== 'nightlife' || branch.venueTypes.some((v) => NIGHT_VENUES.includes(v)))
      .map((p) => ({
        branch,
        code: p.code,
        fils: branch.paused ? applyRate(p.fils, pausePercent * 100) : p.fils,
      }))
      .filter((line) => line.fils > 0),
  )
}
