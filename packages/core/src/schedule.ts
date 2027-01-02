import { addDays, localDate, UAE_OFFSET_MINUTES } from './time.ts'

export interface Schedule {
  /** 0 is Sunday. Empty or missing means every day. */
  days?: readonly number[] | undefined
  /** HH:MM, UAE time. An end at or before the start runs past midnight. */
  from?: string | null | undefined
  to?: string | null | undefined
  startsOn?: string | null | undefined
  endsOn?: string | null | undefined
}

/** When what is on now ends: today or, for a window past midnight, tomorrow. Null when it has no end time. */
export function endsAt(schedule: Schedule | null | undefined, at: Date): Date | null {
  if (!schedule?.to || !isOn(schedule, at)) return null
  const on = (day: string) => new Date(`${day}T${schedule.to}:00+04:00`)
  const today = on(localDate(at))
  return today > at ? today : on(addDays(localDate(at), 1))
}

/** Is it on at this moment? A window past midnight belongs to the day it started. */
export function isOn(schedule: Schedule | null | undefined, at: Date): boolean {
  if (!schedule) return true
  const time = new Date(at.getTime() + UAE_OFFSET_MINUTES * 60_000).toISOString().slice(11, 16)
  const today = localDate(at)
  const from = schedule.from ?? '00:00'
  const to = schedule.to ?? '24:00'
  const dayMatches = (day: string) =>
    (!schedule.days?.length || schedule.days.includes(new Date(`${day}T00:00:00Z`).getUTCDay())) &&
    (!schedule.startsOn || day >= schedule.startsOn) &&
    (!schedule.endsOn || day <= schedule.endsOn)
  if (from < to) return dayMatches(today) && time >= from && time < to
  return (dayMatches(today) && time >= from) || (dayMatches(addDays(today, -1)) && time < to)
}
