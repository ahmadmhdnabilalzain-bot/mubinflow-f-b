import { z } from 'zod'
import { Id } from './fields.ts'

/** What a screen says about a form it sends, so that a lost answer never books the same thing twice. */
export const Sending = {
  /** One for each filling-in of a form. Sent again with it, the first record comes back. */
  sendingKey: Id.nullish(),
  /** Keys whose answers this device has seen. An equal record of theirs is not asked about. */
  seenKeys: z.array(Id).max(50).optional(),
  /** Said on purpose after being asked: this is another one. */
  another: z.boolean().optional(),
}
