import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id, IsoDate } from '../shared/fields.ts'

/** Events this module announces. Names start with "ledger.". */
export const ledgerEvents = {
  /** Money went to a supplier. Lets purchasing show which bills are paid. */
  'ledger.supplier_paid': z.object({
    paymentId: Id,
    supplierId: Id,
    date: IsoDate,
    bills: z.array(z.object({ billId: Id, amountFils: z.int() })),
  }),
  'ledger.period_locked': z.object({ through: IsoDate }),
} satisfies EventDefs
