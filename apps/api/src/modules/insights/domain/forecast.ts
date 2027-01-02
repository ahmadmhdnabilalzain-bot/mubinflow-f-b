import { addDays } from '@mubinflow/core'
import { inRamadan } from './periods.ts'

/** What happened on one day: the sales, and how they fell over the hours. */
export interface DayHistory {
  date: string
  salesFils: number
  /** Sales by hour of the day, 0 to 23. */
  hours: ReadonlyMap<number, number>
}

export interface Estimate {
  date: string
  salesFils: number
  special: 'ramadan' | 'holiday' | null
  basedOn: number
  hours: { hour: number; salesFils: number }[]
}

const WEEKS = 8

/**
 * Expects what the same weekday did lately, newest weighted most. Days inside Ramadan are only compared with Ramadan
 * days, and the others only with others. A public holiday is compared with earlier holidays when there are any.
 * A weekday without history gives nothing rather than a guess from other days.
 */
export function estimate(
  date: string,
  history: ReadonlyMap<string, DayHistory>,
  holidays: ReadonlySet<string> = new Set(),
): Estimate {
  const ramadan = inRamadan(date)
  const holiday = holidays.has(date)
  const special = ramadan ? 'ramadan' : holiday ? 'holiday' : null
  const pick = (accept: (d: string) => boolean, step: number, want: number): DayHistory[] => {
    const found: DayHistory[] = []
    for (let back = step; back <= 400 * step && found.length < want; back += step) {
      const day = history.get(addDays(date, -back))
      if (day && accept(day.date)) found.push(day)
    }
    return found
  }
  let days = holiday ? pick((d) => holidays.has(d), 1, 3) : []
  if (days.length === 0) {
    days = pick((d) => inRamadan(d) === ramadan && !holidays.has(d), 7, WEEKS)
  }
  if (days.length === 0) return { date, salesFils: 0, special, basedOn: 0, hours: [] }
  const weight = (i: number) => days.length - i
  const total = days.reduce((s, _, i) => s + weight(i), 0)
  const salesFils = Math.round(days.reduce((s, d, i) => s + d.salesFils * weight(i), 0) / total)
  const byHour = new Map<number, number>()
  days.forEach((d, i) => {
    for (const [hour, fils] of d.hours) byHour.set(hour, (byHour.get(hour) ?? 0) + fils * weight(i))
  })
  const hours = [...byHour]
    .map(([hour, fils]) => ({ hour, salesFils: Math.round(fils / total) }))
    .sort((a, b) => a.hour - b.hour)
  return { date, salesFils, special, basedOn: days.length, hours }
}

/** Average miss as a share of what happened, in basis points. Days without sales say nothing about it. */
export function averageMiss(days: readonly { expectedFils: number; actualFils: number }[]): number | null {
  const judged = days.filter((d) => d.actualFils > 0 && d.expectedFils > 0)
  if (judged.length === 0) return null
  const sum = judged.reduce((s, d) => s + Math.abs(d.expectedFils - d.actualFils) / d.actualFils, 0)
  return Math.round((sum / judged.length) * 10_000)
}
