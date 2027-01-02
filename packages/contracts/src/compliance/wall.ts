import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDate, IsoDateTime, Name, Ok, OptionalText } from '../shared/fields.ts'

/** The walk round: each sign, paper and date that must be seen on the wall, checked with a photo. */

export const WALL_SEEN = ['ok', 'missing', 'old', 'damaged'] as const
export const WallSeen = z.enum(WALL_SEEN)
export type WallSeen = z.infer<typeof WallSeen>

/** never: not looked at. problem: last look found one. renewed, expired, long_ago: look again. off: not needed. */
export const WallState = z.enum(['problem', 'never', 'expired', 'renewed', 'long_ago', 'ok', 'off'])
export type WallState = z.infer<typeof WallState>

export const WallKey = z.string().max(60)

export const WallThing = z.object({
  key: z.string(),
  kind: z.enum(['paper', 'sign', 'own']),
  title: z.object({ en: z.string(), ar: z.string() }),
  /** The research found no rule that says so: ask the authority, or say it is not needed. */
  unsure: z.boolean(),
  print: z.enum(['pork', 'shisha']).nullable(),
  state: WallState,
  /** When the paper that has to hang there runs out. */
  expiresOn: IsoDate.nullable(),
  number: z.string().nullable(),
  notNeededReason: z.string().nullable(),
  last: z
    .object({
      seen: WallSeen,
      photoId: Id.nullable(),
      note: z.string().nullable(),
      byName: z.string(),
      at: IsoDateTime,
    })
    .nullable(),
})
export type WallThing = z.infer<typeof WallThing>

export const Wall = z.object({
  /** Things that still need a look or a fix. */
  openCount: z.number(),
  things: z.array(WallThing),
})
export type Wall = z.infer<typeof Wall>

export const WallCheckInput = z.object({
  key: WallKey,
  seen: WallSeen,
  photoId: Id.nullish(),
  note: OptionalText,
})
export type WallCheckInput = z.input<typeof WallCheckInput>

export const WallNeedInput = z.object({
  key: WallKey,
  /** Why the branch does not need it. Empty means it does. */
  notNeededReason: OptionalText,
})

export const WallOwnInput = z.object({ title: Name })

const Look = 'compliance.record'
const Manage = 'compliance.manage'

export const wallApi = {
  wall: endpoint({
    method: 'GET',
    path: '/compliance/wall',
    summary: 'What must be seen on the wall of the branch, and what the last look found',
    access: Look,
    scope: 'branch',
    response: Wall,
  }),
  check: endpoint({
    method: 'POST',
    path: '/compliance/wall/checks',
    summary: 'Record a look at one thing, with its photo',
    access: Look,
    scope: 'branch',
    body: WallCheckInput,
    response: Ok,
  }),
  need: endpoint({
    method: 'PUT',
    path: '/compliance/wall/need',
    summary: 'Say whether the branch needs one of them',
    access: Manage,
    scope: 'branch',
    body: WallNeedInput,
    response: Ok,
  }),
  add: endpoint({
    method: 'POST',
    path: '/compliance/wall/own',
    summary: 'Add a sign or paper of the venue’s own to the walk',
    access: Manage,
    scope: 'branch',
    body: WallOwnInput,
    response: z.object({ key: z.string() }),
  }),
}
