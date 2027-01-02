import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'

/** Events this module announces. Names start with "operator.". */
export const operatorEvents = {
  /** The owner of the account should hear by message of something that is coming. */
  'operator.reminder_due': z.object({ code: z.string(), on: z.string() }),
} satisfies EventDefs
