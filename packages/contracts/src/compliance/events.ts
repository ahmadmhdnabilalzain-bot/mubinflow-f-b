import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id, IsoDate } from '../shared/fields.ts'

const Blocked = z.object({
  ingredientId: Id,
  supplierId: Id,
  batchCode: z.string().nullable(),
  /** The stock module's batch, when the goods receipt named one. */
  batchId: Id.nullable(),
})

/** Events this module announces. Names start with "compliance.". */
export const complianceEvents = {
  /** A reading of a fridge or freezer was outside its limit. Stock says what is at risk. */
  'compliance.unit_too_warm': z.object({ equipmentId: Id }),
  /** A supplier batch must not be used in this branch until it is released. */
  'compliance.batch_blocked': Blocked.extend({ reason: z.string() }),
  'compliance.batch_released': Blocked,
  /** Recalled goods were thrown away. Stock takes them off the shelf, so nobody enters it twice. */
  'compliance.batch_disposed': Blocked.extend({
    actionId: Id,
    qty: z.int().positive(),
    note: z.string().nullable(),
    byName: z.string(),
  }),
  /** A fine was paid out of the company's money. The books record it once, as a cost of its own. */
  'compliance.fine_paid': z.object({
    fineId: Id,
    branchId: Id,
    paidOn: IsoDate,
    amountFils: z.int().positive(),
    paidFrom: z.enum(['bank', 'cash_safe', 'petty_cash', 'owner_capital']),
    authority: z.string(),
    reference: z.string().nullable(),
  }),
} satisfies EventDefs
