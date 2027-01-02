/** When the bar must stop, from the hours written in the licence. Times are local, as "HH:MM". */

export interface LastCall {
  state: 'serving' | 'last_call' | 'closed'
  closesAt: string
  minutesLeft: number
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** Minutes from one time of day to the next time it is the other, over midnight if need be. */
const until = (from: number, to: number) => (to - from + 1440) % 1440

/** Null where the licence names no last hour. */
export function lastCall(
  now: string,
  hours: { from: string | null; to: string | null },
  leadMinutes: number,
): LastCall | null {
  if (!hours.to) return null
  const opens = minutes(hours.from ?? '00:00')
  const closes = minutes(hours.to)
  const open = until(opens, minutes(now)) < (until(opens, closes) || 1440)
  if (!open) return { state: 'closed', closesAt: hours.to, minutesLeft: 0 }
  const left = until(minutes(now), closes)
  return { state: left <= leadMinutes ? 'last_call' : 'serving', closesAt: hours.to, minutesLeft: left }
}
