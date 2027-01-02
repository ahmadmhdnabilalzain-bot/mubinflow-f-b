import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id } from '../shared/fields.ts'

const Blocked = z.object({
  ingredientId: Id,
  supplierId: Id,
  batchCode: z.string().nullable(),
  /** The stock module's batch, when the goods receipt named one. */
  batchId: Id.nullable(),
})

/** Events this module announces. Names start with "compliance.". */
export const complianceEvents = {
  /** A supplier batch must not be used in this branch until it is released. */
  'compliance.batch_blocked': Blocked.extend({ reason: z.string() }),
  'compliance.batch_released': Blocked,
} satisfies EventDefs
