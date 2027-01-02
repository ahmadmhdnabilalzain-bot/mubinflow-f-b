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
    supplierNameAr: z.string().nullish(),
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
        /** What this line is worth at the agreed price, without VAT. */
        valueFils: z.int().optional(),
        /** Still the supplier's: counted in stock, owed only once used. Not in the receipt's value. */
        consigned: z.boolean().optional(),
        ingredientName: z.string().optional(),
        ingredientNameAr: z.string().nullish(),
        baseUnit: z.enum(['g', 'ml', 'pc']).optional(),
        /** How it has to be kept, so that the arrival temperature can be judged. */
        storage: z.enum(['chilled', 'frozen', 'hot', 'ambient']).optional(),
      }),
    ),
  }),
  /** What was refused at the door, or accepted although something was wrong. Food safety keeps it. */
  'purchasing.goods_deviation': z.object({
    receiptId: Id,
    supplierId: Id,
    supplierName: z.string(),
    receivedOn: IsoDate,
    lines: z.array(
      z.object({
        /** The line's place on the delivery, as in goods_received. */
        lineNo: z.int(),
        ingredientName: z.string(),
        problem: z.enum(['refused', 'too_warm', 'too_cold', 'expired', 'supplier_licence']),
        temperatureTenthC: z.int().nullable(),
        /** Why it was refused, or why it was taken anyway. */
        note: z.string().nullable(),
        batchCode: z.string().nullable(),
      }),
    ),
  }),
  /** Goods on consignment that went back unused. No money changes hands. */
  'purchasing.consignment_returned': z.object({
    returnId: Id,
    supplierId: Id,
    day: IsoDate,
    lines: z.array(z.object({ ingredientId: Id, qty: z.int() })),
  }),
  /** A supplier gave back part of what was paid, as agreed: by credit note or in money. */
  'purchasing.rebate_received': z.object({
    receivedId: Id,
    rebateId: Id,
    supplierId: Id,
    supplierName: z.string(),
    date: IsoDate,
    netFils: z.int(),
    vatFils: z.int(),
    how: z.enum(['credit_note', 'money']),
  }),
  'purchasing.bill_posted': z.object({
    billId: Id,
    supplierId: Id,
    supplierName: z.string(),
    supplierNameAr: z.string().nullish(),
    supplierTrn: z.string().nullish(),
    /** The supplier charged no VAT: whoever reads this declares it on the net amounts. */
    reverseCharge: z.enum(['goods_import', 'services']).nullish(),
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
        /** What the line costs after claiming VAT: the net amount, and the VAT that cannot be claimed. */
        costFils: z.int().optional(),
        /** For stock lines: what was bought and how much, in milli base units. */
        ingredientId: Id.optional(),
        qty: z.int().optional(),
        /** Given free on top of qty. */
        freeQty: z.int().optional(),
        /** Payment for goods that were on consignment: they are in stock already. */
        consigned: z.boolean().optional(),
        /** The delivery these goods came with. */
        receiptId: Id.optional(),
        /** What the delivery was worth when it arrived. The bill can ask for more or less. */
        receivedFils: z.int().optional(),
        /** Equipment: an asset, written off in equal parts over this many months from the bill date. */
        writeOffMonths: z.int().optional(),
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
    /** The part of the VAT that was claimed with the bill and is now given back. */
    recoverableVatFils: z.int().optional(),
    /** What the credit is for. The cost includes VAT that was never claimed. */
    lines: z
      .array(
        z.object({
          account: z.string(),
          costFils: z.int(),
          /** Which line of the bill, counted from 0. Lets the ledger find the asset it made from it. */
          billLine: z.int().optional(),
        }),
      )
      .optional(),
    /** Money taken off the price of goods that stay: what they cost goes down. */
    priceCuts: z.array(z.object({ billLine: z.int(), ingredientId: Id, costFils: z.int() })).optional(),
    /** Goods that went back to the supplier, in milli base units. Leave the store room. */
    returned: z.array(z.object({ ingredientId: Id, qty: z.int() })).optional(),
  }),
  /** Container deposits that moved: gone back or lost, or given back by the supplier. */
  'purchasing.returnable_moved': z.object({
    moveId: Id,
    supplierId: Id,
    type: z.enum(['returned', 'missing', 'settled']),
    fils: z.int(),
    date: IsoDate,
    how: z.enum(['bill', 'bank', 'cash']).optional(),
    billId: Id.nullish(),
  }),
} satisfies EventDefs
