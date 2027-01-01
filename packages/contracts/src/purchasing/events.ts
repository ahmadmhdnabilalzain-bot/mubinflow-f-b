import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id, IsoDate } from '../shared/fields.ts'

/** Events this module announces. Names start with "purchasing.". */
export const purchasingEvents = {
  'purchasing.goods_received': z.object({
    receiptId: Id,
    supplierId: Id,
    /** Shown on traceability and recall reports. */
    supplierName: z.string().optional(),
    receivedOn: IsoDate,
    /** Value at the agreed prices, without VAT. The bill may differ. */
    valueFils: z.int(),
    lines: z.array(
      z.object({
        ingredientId: Id,
        qty: z.int(),
        batchId: Id.nullable(),
        batchCode: z.string().nullable(),
        expiresOn: IsoDate.nullable(),
        temperatureTenthC: z.int().nullable(),
        ingredientName: z.string().optional(),
        /** How it has to be kept, so that the arrival temperature can be judged. */
        storage: z.enum(['chilled', 'frozen', 'hot', 'ambient']).optional(),
      }),
    ),
  }),
  'purchasing.bill_posted': z.object({
    billId: Id,
    supplierId: Id,
    supplierName: z.string(),
    number: z.string(),
    date: IsoDate,
    dueDate: IsoDate,
    lines: z.array(
      z.object({
        /** stock: ingredients. Otherwise the ledger's key for the expense, such as "cleaning". */
        account: z.string(),
        description: z.string(),
        netFils: z.int(),
        vatFils: z.int(),
      }),
    ),
    netFils: z.int(),
    vatFils: z.int(),
    totalFils: z.int(),
    /** VAT the company may claim back. */
    recoverableVatFils: z.int(),
  }),
  'purchasing.supplier_credit_posted': z.object({
    creditId: Id,
    billId: Id.nullable(),
    supplierId: Id,
    date: IsoDate,
    netFils: z.int(),
    vatFils: z.int(),
    totalFils: z.int(),
  }),
} satisfies EventDefs
