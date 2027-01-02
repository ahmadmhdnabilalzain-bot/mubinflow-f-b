import { UAE_OFFSET_MINUTES } from '@mubinflow/core'

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** The moment a message may leave: now, or the end of the person's quiet hours, which may run over midnight. */
export function notBefore(now: Date, quiet: { from: string | null; to: string | null }): Date {
  if (!quiet.from || !quiet.to || quiet.from === quiet.to) return now
  const local = new Date(now.getTime() + UAE_OFFSET_MINUTES * 60_000)
  const at = local.getUTCHours() * 60 + local.getUTCMinutes()
  const from = minutes(quiet.from)
  const to = minutes(quiet.to)
  const inside = from < to ? at >= from && at < to : at >= from || at < to
  if (!inside) return now
  const wait = (to - at + 1440) % 1440
  return new Date(Math.floor(now.getTime() / 60_000) * 60_000 + wait * 60_000)
}
