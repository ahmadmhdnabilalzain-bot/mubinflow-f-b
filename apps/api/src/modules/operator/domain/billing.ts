import { ADDON_VENUES, type AddonCode } from '@mubinflow/contracts'
import { addDays, roundDiv } from '@mubinflow/core'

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
}

export interface ChargeLine {
  branch: BilledBranch
  code: string
  fils: number
}

/**
 * One line per branch and part of the subscription. An extra for one kind of venue is charged at the branches of that
 * kind, and once when no branch is of it: a restaurant that also caters pays for catering once.
 */
export function chargeLines(
  price: readonly { code: string; fils: number }[],
  branches: readonly BilledBranch[],
): ChargeLine[] {
  return price
    .filter((p) => p.fils > 0)
    .flatMap((p) => {
      const venues = ADDON_VENUES[p.code as AddonCode]
      const matching = venues
        ? branches.filter((b) => b.venueTypes.some((v) => venues.includes(v)))
        : branches
      return (matching.length > 0 ? matching : branches.slice(0, 1)).map((branch) => ({
        branch,
        code: p.code,
        fils: p.fils,
      }))
    })
    .sort((a, b) => branches.indexOf(a.branch) - branches.indexOf(b.branch))
}

/** The difference between two monthly prices for a number of days. */
export const changeFils = (before: number, after: number, days: number): number =>
  Number(roundDiv(BigInt(after - before) * BigInt(days) * 12n, 365n))

/**
 * What comes off a line for days the account was paused. Given after the days have passed, for the days actually taken,
 * so that a pause ended the same morning is worth nothing.
 */
export const pauseCredit = (fils: number, days: number, periodDays: number, pausePercent: number): number =>
  Number(
    roundDiv(
      BigInt(fils) * BigInt(Math.min(days, periodDays)) * BigInt(100 - pausePercent),
      BigInt(periodDays) * 100n,
    ),
  )
