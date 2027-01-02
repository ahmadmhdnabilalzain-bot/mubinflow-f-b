import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "guests.". */
export const guestsEvents = {
  'guests.created': z.object({ guestId: Id }),
  /** Two profiles became one. Every module moves its records from fromId to intoId. */
  'guests.merged': z.object({ fromId: Id, intoId: Id }),
  /** The guest asked to be forgotten. Every module removes personal details it holds. */
  'guests.erased': z.object({
    guestId: Id,
    /** Keyed hashes of the numbers forgotten, for records that name a number and no profile. */
    phoneHashes: z.array(z.string()).optional(),
  }),
  /** Well past their own usual rhythm. */
  'guests.slipping': z.object({ guestId: Id, daysSince: z.int(), usualDays: z.int() }),
  /** One question to a guest, for the inbox to send. `link` opens the page where they answer it. */
  'guests.question_for_guest': z.object({
    guestId: Id,
    kind: z.enum(['complaint_followup', 'why_left']),
    link: z.string(),
    key: z.string(),
  }),
  /** A person approved the answer to a public review. */
  'guests.review_reply_approved': z.object({ feedbackId: Id }),
  'guests.points_changed': z.object({ guestId: Id, points: z.int(), valueFils: z.int() }),
  /** Money owed on a gift card, store credit or pass changed. Positive: the business owes more. */
  'guests.credit_changed': z.object({
    accountId: Id,
    guestId: Id.nullable(),
    kind: z.enum(['gift_card', 'store_credit', 'pass']),
    reason: z.enum(['issue', 'spend', 'refund', 'expire', 'adjust']),
    valueFils: z.int(),
    /** Brought over from the system used before: no money changed hands here. */
    opening: z.boolean().optional(),
    /** Given away: nobody paid for it, so it is a cost of the business. */
    given: z.boolean().optional(),
  }),
} satisfies EventDefs
