/** Shares the requests between server processes the way deploy/Caddyfile.processes does. */
import type { Address } from './http.ts'

/** The same paths as in the Caddyfile. */
const BUSY = /^\/api\/((ordering|payments|guest|reservations)\/|live$|identity\/notifications$)/

export function front(bases: string[]): Address {
  const [first = ''] = bases
  let next = 0
  return (path) => (BUSY.test(path) ? (bases[next++ % bases.length] ?? first) : first)
}
