import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "devices.". */
export const devicesEvents = {
  /**
   * A card terminal answered, or was given up on. `attemptId` is the number the asking module gave the payment.
   * unsure: the card may or may not have been charged, and a person has to look.
   */
  'devices.terminal_answered': z.object({
    attemptId: Id,
    amountFils: z.int(),
    result: z.enum(['approved', 'declined', 'cancelled', 'unsure']),
    /** The number on the terminal's slip. */
    slip: z.string().nullable(),
    /** The till that sent the amount, for what is printed after it. */
    tillId: z.string().nullable().optional(),
    card: z.object({ brand: z.string().nullish(), country: z.string().nullish() }).optional(),
  }),
} satisfies EventDefs
