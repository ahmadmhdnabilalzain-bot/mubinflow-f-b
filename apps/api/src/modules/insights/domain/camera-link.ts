/**
 * A link into the venue's own camera system at a minute, made from the address the venue wrote. Nothing is fetched or
 * kept by us: the link is only opened on the screen of the person who asked.
 */

const ALLOWED = ['http:', 'https:', 'rtsp:', 'rtsps:']
const TOKENS = /\[(start|end|start_unix|end_unix|date|time)\]/g
const UAE_MS = 4 * 3600_000

/** Why an address cannot be used, or null when it can. */
export function patternProblem(pattern: string): 'scheme' | 'password' | 'no_time' | null {
  if (!pattern.match(TOKENS)) return 'no_time'
  let url: URL
  try {
    url = new URL(pattern.replace(TOKENS, '0'))
  } catch {
    return 'scheme'
  }
  if (!ALLOWED.includes(url.protocol)) return 'scheme'
  // A password in the address would be handed to everybody who may look.
  return url.username || url.password ? 'password' : null
}

export function cameraLink(pattern: string, at: Date, minutesBefore: number, minutesAfter: number): string {
  const start = new Date(at.getTime() - minutesBefore * 60_000)
  const end = new Date(at.getTime() + minutesAfter * 60_000)
  const local = new Date(start.getTime() + UAE_MS).toISOString()
  const values: Record<string, string> = {
    start: start.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    end: end.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    start_unix: String(Math.floor(start.getTime() / 1000)),
    end_unix: String(Math.floor(end.getTime() / 1000)),
    // The venue's own day and clock.
    date: local.slice(0, 10),
    time: local.slice(11, 19),
  }
  return pattern.replace(TOKENS, (_, name: string) =>
    encodeURIComponent(values[name] as string).replaceAll('%3A', ':'),
  )
}
