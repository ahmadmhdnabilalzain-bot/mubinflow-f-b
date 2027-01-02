/** Whether somebody is at work now, which decides whether a message may ring. */
import { addDays, localDate, localTime } from '@mubinflow/core'
import { span } from './time.ts'

export interface ShiftTimes {
  day: string
  from: string
  to: string
}

/** A published shift covers this moment. One that runs past midnight still counts after it. */
export function coversNow(shifts: readonly ShiftTimes[], now: Date): boolean {
  const today = localDate(now)
  const [hour = 0, minute = 0] = localTime(now).split(':').map(Number)
  const at = hour * 60 + minute
  return shifts.some((s) => {
    const [from, to] = span(s.from, s.to)
    if (s.day === today) return at >= from && at < to
    return s.day === addDays(today, -1) && at + 24 * 60 < to
  })
}
