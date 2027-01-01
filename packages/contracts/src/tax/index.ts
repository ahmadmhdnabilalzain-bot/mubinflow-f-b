import { z } from 'zod'
import { Channel, Id, IsoDate, IsoDateTime } from '../shared/fields.ts'
import { ItemType, VatCategory } from '../shared/food.ts'

/** Public contract of the tax module: endpoints, schemas and types. */

/** The charges a branch adds and how. Mirrors FeeProfile in packages/core, which does the arithmetic. */
export const FeeProfile = z.object({
  vatBp: z.int(),
  serviceChargeBp: z.int(),
  municipalityFeeBp: z.int(),
  feeOnServiceCharge: z.boolean(),
  vatOnFee: z.boolean(),
  priceBasis: z.enum(['all_inclusive', 'vat_inclusive', 'exclusive']),
})

export const PAYMENT_METHODS = [
  'cash',
  'card',
  'online',
  'aggregator',
  'gift_card',
  'store_credit',
  'deposit',
  'house_account',
  'room_charge',
  'staff_meal',
  'bank_transfer',
  'other',
] as const
export const PaymentMethod = z.enum(PAYMENT_METHODS)
export type PaymentMethod = z.infer<typeof PaymentMethod>

/** A company that wants an invoice in its own name. */
export const Buyer = z.object({
  name: z.string().trim().min(1).max(200),
  nameAr: z.string().trim().max(200).nullish(),
  trn: z
    .string()
    .regex(/^1\d{13}3$/, '15 digits, starting with 1 and ending with 3')
    .nullish(),
  address: z.string().trim().max(300).nullish(),
  emirate: z.string().nullish(),
  email: z.email().nullish(),
})
export type Buyer = z.infer<typeof Buyer>

export const SaleLine = z.object({
  lineId: Id,
  menuItemId: Id.nullable(),
  name: z.string(),
  nameAr: z.string().nullable(),
  type: ItemType,
  /** Thousandths: 1000 is one portion, or one gram when sold by weight. Shared dishes give parts of 1000. */
  qty: z.int(),
  soldBy: z.enum(['portion', 'weight', 'open']),
  unitPriceFils: z.int(),
  options: z.array(
    z.object({
      optionId: Id.nullable(),
      name: z.string(),
      nameAr: z.string().nullable(),
      qty: z.int(),
      priceFils: z.int(),
    }),
  ),
  /** Before and after discounts, in the price basis of the fee profile. */
  grossFils: z.int(),
  discountFils: z.int(),
  amountFils: z.int(),
  vatCategory: VatCategory,
  /** False for deposits, gift cards and other lines without service charge or fee. */
  chargeable: z.boolean(),
})
export type SaleLine = z.infer<typeof SaleLine>

export const SalePayment = z.object({
  paymentId: Id,
  method: PaymentMethod,
  /** Towards the bill, without the tip. */
  amountFils: z.int(),
  tipFils: z.int(),
})
export type SalePayment = z.infer<typeof SalePayment>

/** A settled check, before tax is worked out. */
export const Sale = z.object({
  checkId: Id.nullable(),
  orderId: Id.nullable(),
  orderNumber: z.string().nullable(),
  channel: Channel,
  guestId: Id.nullable(),
  staffId: Id.nullable(),
  tableName: z.string().nullable(),
  covers: z.int().nullable(),
  buyer: Buyer.nullable(),
  feeProfile: FeeProfile,
  lines: z.array(SaleLine).min(1),
  payments: z.array(SalePayment),
  /** Cash rounding, added to what is paid. */
  roundingFils: z.int().default(0),
})
export type Sale = z.infer<typeof Sale>
export type SaleInput = z.input<typeof Sale>

export const InvoiceTotals = z.object({
  netFils: z.int(),
  discountFils: z.int(),
  serviceChargeFils: z.int(),
  municipalityFeeFils: z.int(),
  vatFils: z.int(),
  roundingFils: z.int(),
  /** What the guest owes: net + service charge + fee + VAT + rounding. Tips are not part of it. */
  totalFils: z.int(),
})
export type InvoiceTotals = z.infer<typeof InvoiceTotals>

export const InvoiceLine = SaleLine.extend({ netFils: z.int(), vatFils: z.int() })
export type InvoiceLine = z.infer<typeof InvoiceLine>

/** Everything about an issued invoice. Other modules receive it in the event, so they need not ask again. */
export const InvoiceDocument = Sale.omit({ lines: true, roundingFils: true }).extend({
  id: Id,
  number: z.string(),
  /** receipt: the company has no tax registration. */
  kind: z.enum(['simplified', 'full', 'receipt']),
  branchId: Id,
  businessDay: IsoDate,
  issuedAt: IsoDateTime,
  lines: z.array(InvoiceLine),
  totals: InvoiceTotals,
  /**
   * Set when this invoice takes the place of one that was credited to correct the buyer. No new goods were sold:
   * stock must not be deducted again.
   */
  replacesInvoiceId: Id.nullish(),
})
export type InvoiceDocument = z.infer<typeof InvoiceDocument>

/** Reverses all or part of an invoice. All amounts are positive. */
export const CreditNoteDocument = z.object({
  id: Id,
  number: z.string(),
  invoiceId: Id,
  invoiceNumber: z.string(),
  branchId: Id,
  businessDay: IsoDate,
  issuedAt: IsoDateTime,
  orderId: Id.nullable(),
  guestId: Id.nullable(),
  channel: Channel,
  reason: z.string(),
  lines: z.array(InvoiceLine),
  totals: InvoiceTotals,
})
export type CreditNoteDocument = z.infer<typeof CreditNoteDocument>

/** What to credit. Leave lines out to credit everything that is left. */
export const CreditNoteInput = z.object({
  invoiceId: Id,
  reason: z.string().trim().min(2).max(300),
  lines: z
    .array(
      z.object({
        /** The invoice line's lineId. */
        lineId: Id,
        /** Thousandths, like the invoice. Leave out for all that is left of the line. */
        qty: z.int().positive().nullish(),
      }),
    )
    .min(1)
    .nullish(),
})
export type CreditNoteInput = z.infer<typeof CreditNoteInput>
