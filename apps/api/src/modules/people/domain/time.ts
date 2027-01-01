import { addDays, daysBetween } from '@mubinflow/core'

/** Rota and clock arithmetic in UAE time. A "minute of day" counts from midnight of the day a shift started. */

export const toMinutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

export const toHhmm = (minutes: number): string => {
  const m = ((minutes % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Start and end in minutes of the day. An end at or before the start is the next morning. */
export function span(from: string, to: string): [number, number] {
  const start = toMinutes(from)
  const end = toMinutes(to)
  return [start, end <= start ? end + 1440 : end]
}

/** Working minutes of a planned shift, without the break. */
export function shiftMinutes(from: string, to: string, breakMinutes: number): number {
  const [start, end] = span(from, to)
  return Math.max(0, end - start - breakMinutes)
}

export const instant = (day: string, minuteOfDay: number): Date =>
  new Date(Date.parse(`${day}T00:00:00+04:00`) + minuteOfDay * 60_000)

export const minuteOfDay = (day: string, at: Date | string): number =>
  Math.round((new Date(at).getTime() - Date.parse(`${day}T00:00:00+04:00`)) / 60_000)

export const overlap = (a: readonly [number, number], b: readonly [number, number]): number =>
  Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]))

/** Minutes of a stretch inside a daily window such as 22:00 to 04:00, which may pass midnight. */
export function minutesInWindow(stretch: readonly [number, number], from: string, to: string): number {
  const [start, end] = span(from, to)
  return [-1440, 0, 1440].reduce((sum, shift) => sum + overlap(stretch, [start + shift, end + shift]), 0)
}

/** 0 is Sunday. */
export const weekday = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay()

/** The Monday of the week a day is in. */
export const weekStart = (day: string): string => addDays(day, -((weekday(day) + 6) % 7))

export function datesBetween(from: string, to: string): string[] {
  const days: string[] = []
  for (let i = 0; i <= daysBetween(from, to); i++) days.push(addDays(from, i))
  return days
}

export const monthStart = (month: string): string => `${month}-01`
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10)
}
export const previousMonth = (month: string): string => addMonths(`${month}-01`, -1).slice(0, 7)
export const nextMonth = (month: string): string => addMonths(`${month}-01`, 1).slice(0, 7)

/** Whole months served by the end of a day. */
export function monthsServed(start: string, on: string): number {
  const after = addDays(on, 1)
  let months =
    (Number(after.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
    Number(after.slice(5, 7)) -
    Number(start.slice(5, 7))
  if (addMonths(start, months) > after) months -= 1
  return Math.max(0, months)
}

export const ageOn = (birthDate: string, day: string): number => Math.floor(monthsServed(birthDate, day) / 12)
