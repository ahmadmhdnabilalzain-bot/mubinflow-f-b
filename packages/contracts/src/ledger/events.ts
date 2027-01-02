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
    /** Negative when a payment is taken back, for example a bounced cheque. */
    bills: z.array(z.object({ billId: Id, amountFils: z.int() })),
    method: z.enum(['bank', 'cash', 'cheque']).optional(),
  }),
  /** An expense entered by hand, or cancelled (negative amounts). The VAT return counts it as a purchase. */
  'ledger.expense_recorded': z.object({
    sourceId: Id,
    date: IsoDate,
    description: z.string(),
    supplierName: z.string().nullable(),
    netFils: z.int(),
    /** VAT that may be claimed back. */
    vatFils: z.int(),
    paidInCashFils: z.int(),
    /** Set on a cancellation: the expense it takes back. */
    cancelsSourceId: Id.optional(),
  }),
  /** Equipment was sold. The VAT return declares the sale. */
  'ledger.asset_sold': z.object({
    assetId: Id,
    number: z.string(),
    date: IsoDate,
    buyerName: z.string(),
    buyerTrn: z.string().nullable(),
    netFils: z.int(),
    vatFils: z.int(),
    emirate: z.string(),
    branchId: Id.optional(),
  }),
  'ledger.period_locked': z.object({ through: IsoDate }),
} satisfies EventDefs
