import type { Uptime } from '@mubinflow/contracts'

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
): Omit<Uptime, 'targetPercent'> {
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
