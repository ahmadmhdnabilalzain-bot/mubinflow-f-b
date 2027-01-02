/** Demo venues, made from the console of an installation that holds nothing else. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Ok } from '../shared/fields.ts'

export const DEMO_KINDS = [
  'restaurant',
  'cafeteria',
  'cafe',
  'fine_dining',
  'bar',
  'nightclub',
  'hotel',
  'bakery',
  'cloud_kitchen',
] as const
export const DemoKind = z.enum(DEMO_KINDS)
export type DemoKind = z.infer<typeof DemoKind>

export const demoEmail = (kind: DemoKind) => `${kind === 'restaurant' ? 'demo' : kind}@example.com`
export const DEMO_PASSWORD = 'demo password'

export const DemoVenues = z.object({
  /** False on an installation that serves real companies: nothing can be made there. */
  allowed: z.boolean(),
  /** The one being made now, and what went wrong with the last attempt. */
  making: DemoKind.nullable(),
  failed: DemoKind.nullable(),
  venues: z.array(z.object({ kind: DemoKind, email: z.string(), made: z.boolean() })),
})
export type DemoVenues = z.infer<typeof DemoVenues>

export const demosApi = {
  demos: endpoint({
    method: 'GET',
    path: '/operator/demos',
    summary: 'The demo venues and which are there',
    access: 'operator',
    response: DemoVenues,
  }),
  makeDemo: endpoint({
    method: 'POST',
    path: '/operator/demos',
    summary: 'Make one demo venue, which takes some minutes',
    access: 'operator',
    body: z.object({ kind: DemoKind }),
    response: Ok,
  }),
}
