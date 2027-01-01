import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "guests.". */
export const guestsEvents = {
  'guests.created': z.object({ guestId: Id }),
  /** Two profiles became one. Every module moves its records from fromId to intoId. */
  'guests.merged': z.object({ fromId: Id, intoId: Id }),
  /** The guest asked to be forgotten. Every module removes personal details it holds. */
  'guests.erased': z.object({ guestId: Id }),
  /** Well past their own usual rhythm. */
  'guests.slipping': z.object({ guestId: Id, daysSince: z.int(), usualDays: z.int() }),
  'guests.points_changed': z.object({ guestId: Id, points: z.int(), valueFils: z.int() }),
} satisfies EventDefs
