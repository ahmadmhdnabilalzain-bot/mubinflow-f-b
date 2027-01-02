import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'

/** A restaurant's own web address for its shop, menu and booking page. */

export const WebAddress = z.object({
  host: z.string().nullable(),
  /** The address works. */
  verified: z.boolean(),
  /** What their address has to point to. */
  target: z.string(),
  /** The record that shows the name is theirs. */
  proof: z.object({ name: z.string(), value: z.string() }).nullable(),
  /** What the last check found. Null when it was not just checked. */
  found: z.object({ owned: z.boolean(), pointsHere: z.boolean(), secure: z.boolean() }).nullable(),
})
export type WebAddress = z.infer<typeof WebAddress>

export const HostName = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .regex(/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/)

// Only where guests arrive can an address be checked and certified.
const setup = { access: 'ordering.setup', scope: 'branch', only: 'cloud' } as const

export const webAddressApi = {
  // Asked by the web server in front before it fetches a certificate.
  allowed: endpoint({
    method: 'GET',
    path: '/guest/domain-allowed',
    summary: 'Whether an address has passed the check',
    access: 'public',
    limit: { max: 300, minutes: 1 },
    query: z.object({ domain: z.string().max(253) }),
    response: z.object({ known: z.boolean() }),
  }),
  get: endpoint({
    method: 'GET',
    path: '/ordering/web-address',
    summary: "This branch's own web address",
    ...setup,
    response: WebAddress,
  }),
  save: endpoint({
    method: 'PUT',
    path: '/ordering/web-address',
    summary: 'Set or take away the web address',
    ...setup,
    body: z.object({ host: HostName.nullable() }),
    response: WebAddress,
  }),
  check: endpoint({
    method: 'POST',
    path: '/ordering/web-address/check',
    summary: 'Check that the address is theirs and points here',
    ...setup,
    limit: { max: 30, minutes: 10 },
    response: WebAddress,
  }),
}
