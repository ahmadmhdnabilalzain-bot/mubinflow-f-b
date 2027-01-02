import type { Uptime } from '@mubinflow/contracts'
import { UAE_OFFSET_MINUTES } from '@mubinflow/core'

const MINUTE = 60_000
/** Less than this says nothing yet. */
const LEAST_MINUTES = 60

export const minuteOf = (at: Date): Date => new Date(Math.floor(at.getTime() / MINUTE) * MINUTE)

/** The share of whole minutes, from the first one watched until now, in which the server was running. */
export function uptimeOf(
  first: Date | null,
  now: Date,
  /** Minutes noted outside announced work. */
  seen: number,
  plannedMinutes = 0,
): Omit<Uptime, 'targetPercent' | 'days'> {
  if (!first) return { percent: null, since: null, downMinutes: 0, plannedMinutes: 0 }
  const expected = (minuteOf(now).getTime() - first.getTime()) / MINUTE - plannedMinutes
  if (expected < LEAST_MINUTES) {
    return { percent: null, since: first.toISOString(), downMinutes: 0, plannedMinutes }
  }
  const down = Math.max(0, expected - seen)
  // Rounded down: a minute that was missed must not disappear into 100.
  const percent = Math.floor(((expected - down) / expected) * 10_000) / 100
  return { percent, since: first.toISOString(), downMinutes: down, plannedMinutes }
}

const DAY = 86_400_000

/**
 * One figure for each of the last days: the share of its watched minutes in which the server was running. Announced
 * work is left out, as above.
 */
export function daysOf(
  first: Date | null,
  now: Date,
  beats: readonly Date[],
  planned: readonly { from: Date; to: Date }[],
  count = 30,
): Uptime['days'] {
  const offset = UAE_OFFSET_MINUTES * MINUTE
  const localDay = (at: number) => Math.floor((at + offset) / DAY)
  const seen = new Map<number, number>()
  const within = (at: number) => planned.some((w) => at >= w.from.getTime() && at < w.to.getTime())
  for (const beat of beats) {
    if (!within(beat.getTime()))
      seen.set(localDay(beat.getTime()), (seen.get(localDay(beat.getTime())) ?? 0) + 1)
  }
  const today = localDay(now.getTime())
  return Array.from({ length: count }, (_, i) => {
    const day = today - count + 1 + i
    const date = new Date(day * DAY).toISOString().slice(0, 10)
    if (!first) return { date, percent: null }
    const from = Math.max(day * DAY - offset, minuteOf(first).getTime())
    const until = Math.min((day + 1) * DAY - offset, minuteOf(now).getTime())
    const announced = planned.reduce(
      (sum, w) => sum + Math.max(0, Math.min(until, w.to.getTime()) - Math.max(from, w.from.getTime())),
      0,
    )
    const expected = Math.round((until - from - announced) / MINUTE)
    if (expected <= 0) return { date, percent: null }
    const share = Math.min(expected, seen.get(day) ?? 0) / expected
    return { date, percent: Math.floor(share * 10_000) / 100 }
  })
}
