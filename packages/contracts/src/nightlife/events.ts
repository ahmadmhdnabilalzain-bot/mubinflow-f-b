import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id, IsoDate } from '../shared/fields.ts'

/** Events this module announces. Names start with "nightlife.". */
export const nightlifeEvents = {
  /** A walk-out's unpaid amount is given up. The invoice stays as it was; the books take the loss. */
  'nightlife.debt_written_off': z.object({
    debtId: Id,
    amountFils: z.int().positive(),
    businessDay: IsoDate,
  }),
} satisfies EventDefs
