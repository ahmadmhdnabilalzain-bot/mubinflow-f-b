import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

/** Events this module announces. Names start with "segments.". */
export const segmentsEvents = {
  /** A charge or its reversal waits to be sent to the hotel system, after the till's work is saved. */
  'segments.room_posting_due': z.object({ postingId: Id }),
} satisfies EventDefs
