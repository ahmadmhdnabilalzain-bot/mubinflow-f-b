/** When venues are most likely closed, in UAE time. Planned work stays inside. */
export const QUIET_HOURS = { from: 4, to: 10 } as const

/** Whether work from start to end lies within the quiet hours of one morning. */
export function quietWork(start: Date, end: Date, offsetMinutes: number): boolean {
  const local = (at: Date) => new Date(at.getTime() + offsetMinutes * 60_000)
  const [a, b] = [local(start), local(end)]
  const minutes = (at: Date) => at.getUTCHours() * 60 + at.getUTCMinutes()
  return (
    a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10) &&
    minutes(a) >= QUIET_HOURS.from * 60 &&
    minutes(b) <= QUIET_HOURS.to * 60 &&
    b > a
  )
}

export interface Window {
  from: Date
  to: Date
}

/** Overlapping pieces of announced work joined, so that no minute is counted twice. */
export function joinWindows(windows: readonly Window[]): Window[] {
  const sorted = [...windows].sort((a, b) => a.from.getTime() - b.from.getTime())
  const joined: Window[] = []
  for (const next of sorted) {
    const last = joined.at(-1)
    if (last && next.from <= last.to) last.to = new Date(Math.max(last.to.getTime(), next.to.getTime()))
    else joined.push({ ...next })
  }
  return joined
}
