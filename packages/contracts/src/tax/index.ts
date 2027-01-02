import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import {
  Channel,
  counted,
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  Ok,
  Page,
  paged,
  Shown,
} from '../shared/fields.ts'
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
  /** Eaten or taken by the owners: money they took out. */
  'owner',
  'bank_transfer',
  /** A prepaid pass: money taken when it was sold, used a visit at a time. */
  'pass',
  'other',
] as const
export const PaymentMethod = z.enum(PAYMENT_METHODS)
export type PaymentMethod = z.infer<typeof PaymentMethod>

/** Ways of paying that use money taken, and counted, earlier: no new money comes in with them. */
export const PAID_BEFORE: readonly PaymentMethod[] = ['gift_card', 'store_credit', 'deposit', 'pass']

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
  /** Trade licence of the buyer. E-invoices to a company without a tax number need it. */
  tradeLicenceNo: z.string().trim().max(40).nullish(),
  /** Who issued that licence. */
  licenceAuthority: z.string().trim().max(120).nullish(),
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
  /** On an invoice that replaces another: this money was not on the replaced one. */
  fresh: z.boolean().optional(),
  /** What was given back out of it before this invoice was made. amountFils is what is left. */
  returnedFils: z.int().optional(),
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
  /**
   * Set on the invoice for money taken in advance, such as a booking deposit. It is credited again when the money is
   * used, and the sale is then invoiced in full.
   */
  advance: z.boolean().optional(),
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
  /** Who issued it. */
  issuedByName: z.string().nullish(),
  /** Set when it takes back an advance invoice: the money is owed to the guest again, or pays the final bill. */
  advance: z.boolean().optional(),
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

/** Everything printed on an invoice or credit note. The printer package draws receipts from this. */
export const ReceiptDocument = z.object({
  type: z.enum(['invoice', 'credit_note']),
  id: Id,
  number: z.string(),
  /** receipt: the seller has no tax registration, so no VAT and no "Tax Invoice" title. */
  kind: z.enum(['simplified', 'full', 'receipt']),
  issuedAt: IsoDateTime,
  businessDay: IsoDate,
  /** Shown when it differs from the day of issue. */
  supplyDate: IsoDate,
  /** This document was printed before. */
  copy: z.boolean(),
  seller: z.object({
    legalName: z.string(),
    legalNameAr: z.string().nullable(),
    branchName: z.string(),
    branchNameAr: z.string().nullable(),
    address: z.string().nullable(),
    addressAr: z.string().nullable(),
    emirate: z.string(),
    phone: z.string().nullable(),
    trn: z.string().nullable(),
    tradeLicenceNo: z.string().nullable(),
  }),
  buyer: Buyer.nullable(),
  orderNumber: z.string().nullable(),
  tableName: z.string().nullable(),
  lines: z.array(InvoiceLine),
  totals: InvoiceTotals,
  vatBreakdown: z.array(
    z.object({ category: z.string(), rateBp: z.int(), taxableFils: z.int(), vatFils: z.int() }),
  ),
  serviceChargeBp: z.int(),
  municipalityFeeBp: z.int(),
  vatBp: z.int(),
  priceBasis: FeeProfile.shape.priceBasis,
  payments: z.array(z.object({ method: PaymentMethod, amountFils: z.int(), tipFils: z.int() })),
  /** Only on credit notes: what the invoice was, what it is now, and why. */
  credit: z
    .object({
      invoiceId: Id,
      invoiceNumber: z.string(),
      invoiceIssuedAt: IsoDateTime,
      originalTotalFils: z.int(),
      correctedTotalFils: z.int(),
      reason: z.string(),
    })
    .nullable(),
  /** Only on an invoice that replaces another: the number it replaces. */
  replacesNumber: z.string().nullable(),
})
export type ReceiptDocument = z.infer<typeof ReceiptDocument>

export const EINVOICE_STATES = ['incomplete', 'waiting', 'sent', 'accepted', 'rejected', 'failed'] as const
export const EInvoiceState = z.enum(EINVOICE_STATES)
export type EInvoiceState = z.infer<typeof EInvoiceState>

export const InvoiceSummary = z.object({
  id: Id,
  number: z.string(),
  kind: z.enum(['simplified', 'full', 'receipt']),
  issuedAt: IsoDateTime,
  businessDay: IsoDate,
  channel: Channel,
  tableName: z.string().nullable(),
  orderNumber: z.string().nullable(),
  buyerName: z.string().nullable(),
  netFils: z.int(),
  serviceChargeFils: z.int(),
  municipalityFeeFils: z.int(),
  /** Cash rounding. Before tax, service charge, fee, VAT and this add up to the total. */
  roundingFils: z.int(),
  vatFils: z.int(),
  totalFils: z.int(),
  creditedFils: z.int(),
  einvoice: EInvoiceState.nullable(),
})
export type InvoiceSummary = z.infer<typeof InvoiceSummary>

export const InvoiceDetail = z.object({
  invoice: InvoiceDocument,
  creditNotes: z.array(CreditNoteDocument),
  /** What can still be refunded, by lineId, in thousandths. */
  left: z.record(z.string(), z.int()),
  einvoice: EInvoiceState.nullable(),
  replacedByNumber: z.string().nullable(),
  /** More than 14 days since the sale: a company invoice is now late. */
  late: z.boolean(),
})
export type InvoiceDetail = z.infer<typeof InvoiceDetail>

export const FeeSettingsInput = z.object({
  validFrom: IsoDate,
  serviceChargeBp: z.int().min(0).max(2_500),
  serviceChargeChannels: z.array(Channel),
  municipalityFeeBp: z.int().min(0).max(2_500),
  /** Unsettled in UAE law. Must be answered when there is a fee. */
  feeOnServiceCharge: z.boolean().nullable(),
  vatOnFee: z.boolean().nullable(),
  priceBasis: z.enum(['all_inclusive', 'vat_inclusive']),
  /** The owner read the warning that a service charge may not be allowed here. */
  acceptServiceChargeWarning: z.boolean().default(false),
  note: z.string().trim().max(500).nullish(),
  /** Days on which the fee is not charged, as the authority granted. No last day: until changed. */
  reliefFrom: IsoDate.nullish(),
  reliefTo: IsoDate.nullish(),
  /** Sharjah hotels: free food above this share of the year's sales bears the fee. Unanswered: nothing worked out. */
  freeFoodAllowanceBp: z.int().min(0).max(10_000).nullish(),
})
export type FeeSettingsInput = z.infer<typeof FeeSettingsInput>

export const FeeSettingsRow = z.object({
  validFrom: IsoDate,
  serviceChargeBp: z.int(),
  serviceChargeChannels: z.array(Channel),
  municipalityFeeBp: z.int(),
  feeOnServiceCharge: z.boolean(),
  vatOnFee: z.boolean(),
  priceBasis: z.enum(['all_inclusive', 'vat_inclusive', 'exclusive']),
  note: z.string().nullable(),
  reliefFrom: IsoDate.nullable(),
  reliefTo: IsoDate.nullable(),
  freeFoodAllowanceBp: z.int().nullable(),
})
export type FeeSettingsRow = z.infer<typeof FeeSettingsRow>

export const FeeSettings = z.object({
  today: IsoDate,
  vatRegistered: z.boolean(),
  vatBp: z.int(),
  /** Newest first. */
  history: z.array(FeeSettingsRow),
  current: FeeSettingsRow.nullable(),
  /** The government fee the law probably asks of this branch. Null: none was found for this kind of venue. */
  suggestion: z
    .object({
      key: z.string(),
      rateBp: z.int().nullable(),
      confidence: z.enum(['official', 'reported', 'unclear']),
      source: z.string(),
      authority: z.object({ name: z.string(), nameAr: z.string() }),
    })
    .nullable(),
  serviceChargeWarning: z.boolean(),
})
export type FeeSettings = z.infer<typeof FeeSettings>

export const VAT_BOXES = [
  '1a',
  '1b',
  '1c',
  '1d',
  '1e',
  '1f',
  '1g',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
  '13',
  '14',
] as const
export const VatBox = z.enum(VAT_BOXES)
export type VatBox = z.infer<typeof VatBox>

export const VatPeriodInput = z.object({
  /** VAT is filed every one or three months. */
  months: z.union([z.literal(1), z.literal(3)]),
  /** A month in which a quarterly period starts, as the certificate shows. */
  firstMonth: z.int().min(1).max(3),
})
export type VatPeriodInput = z.infer<typeof VatPeriodInput>
export const VatPeriod = VatPeriodInput.extend({ from: IsoDate, to: IsoDate })
export type VatPeriod = z.infer<typeof VatPeriod>

export const VAT_FINDINGS = [
  'return_due',
  'supplier_without_trn',
  'expense_without_paper',
  'cash_over_limit',
  'late_documents',
  'einvoices_not_sent',
] as const
export const VatHealth = z.object({
  /** Documents from this day on were looked at. */
  from: IsoDate,
  findings: z.array(
    z.object({
      code: z.enum(VAT_FINDINGS),
      count: z.int(),
      /** The VAT the finding is about, where it is about an amount. */
      vatFils: z.int(),
      /** return_due: the last day to file and pay. */
      date: IsoDate.nullable(),
    }),
  ),
})
export type VatHealth = z.infer<typeof VatHealth>

export const VatBoxRow = z.object({
  box: VatBox,
  amountFils: z.int(),
  vatFils: z.int(),
  /** Late documents of periods already filed, included in the two columns before. */
  adjustmentFils: z.int(),
})
export type VatBoxRow = z.infer<typeof VatBoxRow>

export const VatDocument = z.object({
  box: VatBox,
  sourceType: z.enum([
    'invoice',
    'credit_note',
    'bill',
    'supplier_credit',
    'expense',
    'asset_sale',
    'intercompany_out',
    'intercompany_in',
    'settlement',
  ]),
  sourceId: Id,
  number: z.string(),
  date: IsoDate,
  party: z.string().nullable(),
  amountFils: z.int(),
  vatFils: z.int(),
  /** Belongs to a period that was already filed. */
  late: z.boolean(),
  /** Paid in cash above the legal limit: its VAT is left out until checked. */
  blockedCash: z.boolean(),
})
export type VatDocument = z.infer<typeof VatDocument>

const Period = z.object({ from: IsoDate, to: IsoDate })

export const VatReturn = z.object({
  from: IsoDate,
  to: IsoDate,
  dueOn: IsoDate,
  filed: z.object({ at: IsoDateTime, reference: z.string().nullable() }).nullable(),
  boxes: z.array(VatBoxRow),
  documents: z.array(VatDocument),
  /** Filed periods only: documents dated in them that arrived afterwards. The next return takes them. */
  arrivedAfterFiling: z.int().optional(),
  /** Which of the companies it is for. Only where there is more than one. */
  business: z
    .object({ id: Id, name: z.string(), trn: z.string().nullable(), grouped: z.boolean() })
    .optional(),
})
export type VatReturn = z.infer<typeof VatReturn>

/** Records of a period are kept longer while a refund claim for it is undecided. */
export const RefundClaims = z.object({ openFor: z.array(IsoDate) })
export type RefundClaims = z.infer<typeof RefundClaims>
export const PeriodRecords = z.object({ claimOpen: z.boolean(), keptUntil: IsoDate })
export type PeriodRecords = z.infer<typeof PeriodRecords>

export const TaxChoices = z.object({
  /** Whether output VAT is charged on a bill paid wholly as a staff meal. Unanswered: it is. */
  staffMealVat: z.enum(['unasked', 'charge', 'none']),
  /** When a booking deposit gets its tax invoice. Unanswered: when it is used. */
  depositInvoice: z.enum(['unasked', 'at_use', 'at_receipt']),
  /**
   * A set sold at one price whose parts are taxed differently. Cabinet Decision 149 of 2026 taxes an inseparable
   * composite supply as one; how it reads for a set menu is not settled. Unanswered: as the set itself is marked.
   */
  compositeSupply: z.enum(['unasked', 'as_marked', 'main_part']).default('unasked'),
})
export type TaxChoices = z.infer<typeof TaxChoices>

/** Something given away for nothing. A negative value corrects a line entered wrongly. */
export const FreeSupplyInput = z.object({
  date: IsoDate,
  /** Who got it, where it is known. */
  recipient: z.string().trim().max(200).nullish(),
  description: z.string().trim().min(1).max(200),
  /** What it cost the business, without VAT. */
  valueFils: z.int().refine((v) => v !== 0, 'Enter an amount'),
  entityId: Id.nullish(),
})
export const FreeSupplyReport = z.object({
  entries: z.array(
    z.object({
      id: Id,
      date: IsoDate,
      recipient: z.string().nullable(),
      description: z.string(),
      valueFils: z.int(),
    }),
  ),
  recipients: z.array(z.object({ name: z.string(), valueFils: z.int(), over: z.boolean() })),
  totalFils: z.int(),
  /** Output tax on what went to recipients above their limit. */
  vatFils: z.int(),
  overTaxLimit: z.boolean(),
  perRecipientFils: z.int(),
  perYearVatFils: z.int(),
})
export type FreeSupplyReport = z.infer<typeof FreeSupplyReport>

/** Cash about to be paid for purchases: each supply is one bill, or one expense. */
export const CashCheckInput = z.object({
  date: IsoDate,
  /** For an expense: the branch that spends. */
  branchId: Id.nullish(),
  supplies: z
    .array(z.object({ billId: Id.nullish(), amountFils: z.int().positive() }))
    .min(1)
    .max(200),
})
export const CashCheck = z.object({
  /** Whether the rule is in force on that day. */
  applies: z.boolean(),
  /** One purchase would be paid more than the limit in cash. */
  overSupply: z.boolean(),
  /** The cash of the last 12 months would pass the limit. */
  overYear: z.boolean(),
  yearFils: z.int(),
  perSupplyFils: z.int(),
  perYearFils: z.int(),
})
export type CashCheck = z.infer<typeof CashCheck>

/** Whether some of the companies file as one tax group. Asked, never guessed. */
export const TaxGroup = z.object({
  answer: z.enum(['unasked', 'separate', 'group']),
  trn: z
    .string()
    .regex(/^1\d{13}3$/, '15 digits, starting with 1 and ending with 3')
    .nullable(),
  members: z.array(Id),
})
export type TaxGroup = z.infer<typeof TaxGroup>

const Party = z.object({
  name: z.string(),
  nameAr: z.string().nullable(),
  trn: z.string().nullable(),
  address: z.string().nullable(),
  addressAr: z.string().nullable(),
})

/** Stock sent between two of the companies, as the invoice between them. */
export const Intercompany = z.object({
  id: Id,
  number: z.string(),
  date: IsoDate,
  /** The goods came back: the amounts are negative. */
  returned: z.boolean(),
  fromEntityId: Id,
  toEntityId: Id,
  netFils: z.int(),
  vatFils: z.int(),
  /** Both are in one tax group: no VAT. */
  disregarded: z.boolean(),
  seller: Party,
  buyer: Party,
})
export type Intercompany = z.infer<typeof Intercompany>
export const IntercompanyState = z.object({
  answer: z.enum(['unasked', 'charge', 'accountant']),
  documents: z.array(Intercompany),
})
export type IntercompanyState = z.infer<typeof IntercompanyState>

export const FeeStatement = z.object({
  month: z.string(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  emirate: z.string(),
  /** Which rule the fee comes from, for the authority's name. */
  ruleKey: z.string().nullable(),
  fileBy: IsoDate.nullable(),
  authority: z.object({ name: z.string(), nameAr: z.string() }).nullable(),
  /** Sharjah hotels: what was given away this year, at menu prices less VAT, against the limit. */
  freeFood: z
    .object({
      valueFils: z.int(),
      salesFils: z.int(),
      allowanceBp: z.int().nullable(),
      excessFils: z.int().nullable(),
      feeFils: z.int().nullable(),
    })
    .nullable(),
  days: z.array(
    z.object({
      day: IsoDate,
      invoices: z.int(),
      salesFils: z.int(),
      serviceChargeFils: z.int(),
      feeFils: z.int(),
    }),
  ),
  totals: z.object({
    invoices: z.int(),
    salesFils: z.int(),
    serviceChargeFils: z.int(),
    feeFils: z.int(),
  }),
})
export type FeeStatement = z.infer<typeof FeeStatement>

export const EInvoiceRecord = z.object({
  id: Id,
  documentType: z.enum(['invoice', 'credit_note']),
  documentId: Id,
  invoiceId: Id,
  number: z.string(),
  buyerName: z.string(),
  totalFils: z.int(),
  state: EInvoiceState,
  /** Codes of missing or wrong data, or the provider's own reasons. */
  problems: z.array(z.object({ code: z.string(), detail: z.string().nullable() })),
  attempts: z.int(),
  sentAt: IsoDateTime.nullable(),
  dueBy: IsoDate,
  providerId: z.string().nullable(),
})
export type EInvoiceRecord = z.infer<typeof EInvoiceRecord>

export const IncomingEInvoice = z.object({
  id: Id,
  supplierName: z.string(),
  supplierTrn: z.string().nullable(),
  number: z.string(),
  date: IsoDate,
  netFils: z.int(),
  vatFils: z.int(),
  totalFils: z.int(),
  status: z.enum(['new', 'used']),
  receivedAt: IsoDateTime,
})
export type IncomingEInvoice = z.infer<typeof IncomingEInvoice>

export const EInvoiceSettings = z.object({
  enabled: z.boolean(),
  /** Who issued the trade licence, as printed on it. */
  licenceAuthority: z.string().trim().max(120).nullable(),
  /** Whether meals count as goods or services is open. The owner's accountant chooses. */
  itemType: z.enum(['G', 'S', 'B']).nullable(),
  /** HS code for goods, service code for services. */
  itemCode: z.string().trim().max(20).nullable(),
  /** Tax identification number (10 digits) of a business that is not registered for VAT. */
  tin: z
    .string()
    .regex(/^1\d{9}$/, '10 digits, starting with 1')
    .nullable()
    .default(null),
  /** Account that transfers go to, printed on invoices paid that way. */
  iban: z
    .string()
    .regex(/^AE\d{21}$/, 'AE followed by 21 digits')
    .nullable()
    .default(null),
  /** When the accredited provider was appointed. */
  providerAppointedOn: IsoDate.nullable(),
})
export type EInvoiceSettings = z.infer<typeof EInvoiceSettings>

export const Readiness = z.object({
  settings: EInvoiceSettings,
  salesLast12MonthsFils: z.int(),
  group: z.enum(['large', 'others']),
  appointBy: IsoDate,
  liveBy: IsoDate,
  provider: z.string(),
  checks: z.array(z.object({ key: z.string(), ok: z.boolean() })),
})
export type Readiness = z.infer<typeof Readiness>

export const taxApi = {
  knownBuyers: endpoint({
    method: 'GET',
    path: '/tax/buyers',
    summary: 'Companies invoiced before or with an account, by name or tax number',
    access: 'ordering.take_orders',
    scope: 'branch',
    query: z.object({ search: z.string().trim().min(2).max(100) }),
    response: z.array(Buyer),
  }),
  listInvoices: endpoint({
    method: 'GET',
    path: '/tax/invoices',
    summary: 'Invoices of this branch',
    access: 'tax.view',
    scope: 'branch',
    query: Page.extend({
      from: IsoDate.optional(),
      to: IsoDate.optional(),
      search: z.string().trim().max(100).optional(),
      show: z.enum(['all', 'company', 'refunded']).default('all'),
    }),
    /** The figures cover everything found, not only this page. */
    response: paged(InvoiceSummary).extend({ count: z.int(), salesFils: z.int() }),
  }),
  getInvoice: endpoint({
    method: 'GET',
    path: '/tax/invoices/:id',
    summary: 'One invoice with its credit notes',
    access: 'tax.view',
    scope: 'branch',
    params: IdParams,
    response: InvoiceDetail,
  }),
  createCreditNote: endpoint({
    method: 'POST',
    path: '/tax/credit-notes',
    summary: 'Refund all or part of an invoice',
    access: 'tax.issue_credit_notes',
    scope: 'branch',
    approval: true,
    body: CreditNoteInput,
    response: CreditNoteDocument,
  }),
  reissueInvoice: endpoint({
    method: 'POST',
    path: '/tax/invoices/:id/reissue',
    summary: 'Credit an invoice and issue it again with the right buyer',
    access: 'tax.issue_credit_notes',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: z.object({ buyer: Buyer }),
    response: InvoiceDocument,
  }),
  invoiceDocument: endpoint({
    method: 'GET',
    path: '/tax/invoices/:id/document',
    summary: 'An invoice as it is printed',
    access: 'tax.view',
    scope: 'branch',
    params: IdParams,
    response: ReceiptDocument,
  }),
  creditNotePrint: endpoint({
    method: 'GET',
    path: '/tax/credit-notes/:id/document',
    summary: 'A credit note as it is printed',
    access: 'tax.view',
    scope: 'branch',
    params: IdParams,
    response: ReceiptDocument,
  }),
  markPrinted: endpoint({
    method: 'POST',
    path: '/tax/documents/:id/printed',
    summary: 'Note that a document was printed',
    access: 'tax.view',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  feeSettings: endpoint({
    method: 'GET',
    path: '/tax/fee-settings',
    summary: 'Service charge, fees and price basis of this branch',
    access: 'tax.view',
    scope: 'branch',
    response: FeeSettings,
  }),
  saveFeeSettings: endpoint({
    method: 'PUT',
    path: '/tax/fee-settings',
    summary: 'Change charges from a date on',
    access: 'tax.manage_settings',
    scope: 'branch',
    body: FeeSettingsInput,
    response: FeeSettings,
  }),
  choices: endpoint({
    method: 'GET',
    path: '/tax/choices',
    summary: 'What the business chose where the tax rules leave it open',
    access: 'tax.view',
    response: TaxChoices,
  }),
  saveChoices: endpoint({
    method: 'PUT',
    path: '/tax/choices',
    summary: 'VAT on staff meals, and when a booking deposit is invoiced',
    access: 'tax.manage_settings',
    wholeCompany: true,
    body: TaxChoices,
    response: TaxChoices,
  }),
  taxGroup: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/group',
    summary: 'Whether some of the companies file as one tax group',
    access: 'tax.view',
    response: TaxGroup,
  }),
  saveTaxGroup: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/tax/group',
    summary: 'Answer whether there is a tax group',
    access: 'tax.file_returns',
    wholeCompany: true,
    body: TaxGroup,
    response: TaxGroup,
  }),
  intercompany: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/intercompany',
    summary: 'Stock sent between two of the companies',
    access: 'tax.view',
    response: IntercompanyState,
  }),
  saveIntercompany: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/tax/intercompany',
    summary: 'Answer whether VAT is charged on stock sent between the companies',
    access: 'tax.file_returns',
    wholeCompany: true,
    body: z.object({ answer: z.enum(['charge', 'accountant']) }),
    response: IntercompanyState,
  }),
  intercompanyDocument: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/intercompany/:id',
    summary: 'One invoice between two of the companies, for printing',
    access: 'tax.view',
    params: IdParams,
    response: Intercompany,
  }),
  checkCashLimit: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/tax/cash-limit',
    summary: 'Whether a cash payment would lose the input VAT',
    access: 'ledger.record_expenses',
    body: CashCheckInput,
    response: CashCheck,
  }),
  freeSupplies: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/free-supplies',
    summary: 'Goods and samples given away in the last 12 months',
    access: 'tax.view',
    query: z.object({ entityId: Id.optional() }),
    response: FreeSupplyReport,
  }),
  addFreeSupply: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/tax/free-supplies',
    summary: 'Record something given away for nothing',
    access: 'tax.file_returns',
    wholeCompany: true,
    body: FreeSupplyInput,
    response: FreeSupplyReport,
  }),
  vatPeriod: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/vat-period',
    summary: 'How often VAT is filed, and the period now waiting',
    access: 'tax.view',
    response: VatPeriod,
  }),
  saveVatPeriod: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/tax/vat-period',
    summary: 'Set how often VAT is filed',
    access: 'tax.file_returns',
    wholeCompany: true,
    body: VatPeriodInput,
    response: VatPeriod,
  }),
  periodRecords: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/period-records',
    summary: 'How long the records of a VAT period are kept, and whether a refund claim for it is undecided',
    access: 'tax.view',
    query: z.object({ periodTo: IsoDate }),
    response: PeriodRecords,
  }),
  saveRefundClaim: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/tax/refund-claims',
    summary: 'Mark a period’s refund claim as undecided, or as decided',
    access: 'tax.file_returns',
    wholeCompany: true,
    body: z.object({ periodTo: IsoDate, open: z.boolean() }),
    response: PeriodRecords,
  }),
  vatHealth: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/vat-health',
    summary: 'What an auditor would ask about before the next return',
    access: 'tax.view',
    response: VatHealth,
  }),
  vatReturn: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/vat-return',
    summary: 'The VAT return for a period',
    access: 'tax.view',
    query: Period.extend({ entityId: Id.optional() }),
    response: VatReturn,
  }),
  listVatReturns: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/vat-returns',
    summary: 'Returns already filed',
    access: 'tax.view',
    query: z.object({ entityId: Id.optional() }),
    response: z.array(z.object({ from: IsoDate, to: IsoDate, filedAt: IsoDateTime, netFils: z.int() })),
  }),
  fileVatReturn: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/tax/vat-returns',
    summary: 'Mark a period as filed and lock it',
    access: 'tax.file_returns',
    body: Period.extend({ reference: z.string().trim().max(100).nullish(), entityId: Id.nullish() }),
    response: VatReturn,
  }),
  feeStatement: endpoint({
    method: 'GET',
    path: '/tax/fee-statement',
    summary: 'Municipality or tourism fee of one month',
    access: 'tax.view',
    scope: 'branch',
    query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }),
    response: FeeStatement,
  }),
  readiness: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/einvoicing/readiness',
    summary: 'What is needed for e-invoicing',
    access: 'tax.view',
    response: Readiness,
  }),
  saveEInvoiceSettings: endpoint({
    only: 'cloud',
    method: 'PUT',
    path: '/tax/einvoicing/settings',
    summary: 'Change e-invoicing settings',
    access: 'tax.manage_einvoicing',
    wholeCompany: true,
    body: EInvoiceSettings,
    response: Readiness,
  }),
  listEInvoices: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/einvoices',
    summary: 'E-invoices sent and waiting',
    access: 'tax.manage_einvoicing',
    query: Page.extend({ state: EInvoiceState.optional() }),
    response: paged(EInvoiceRecord),
  }),
  retryEInvoice: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/tax/einvoices/:id/send',
    summary: 'Check the data again and send now',
    access: 'tax.manage_einvoicing',
    wholeCompany: true,
    params: IdParams,
    response: EInvoiceRecord,
  }),
  missingEInvoices: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/e-invoices/missing',
    summary: 'Purchases with VAT claimed and no e-invoice from the supplier',
    access: 'tax.view',
    wholeCompany: true,
    query: Shown,
    response: counted(
      z.object({
        date: IsoDate,
        supplier: z.string().nullable(),
        number: z.string(),
        vatFils: z.int(),
        /** Every VAT-registered supplier had to send one by then; before, only the large ones. */
        certain: z.boolean(),
      }),
    ),
  }),
  listIncoming: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/einvoices/incoming',
    summary: 'E-invoices received from suppliers',
    access: 'tax.manage_einvoicing',
    response: z.array(IncomingEInvoice),
  }),
  checkIncoming: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/tax/einvoices/incoming/check',
    summary: 'Ask the provider for new supplier e-invoices',
    access: 'tax.manage_einvoicing',
    wholeCompany: true,
    response: z.object({ received: z.int() }),
  }),
  auditFile: endpoint({
    only: 'cloud',
    method: 'GET',
    path: '/tax/audit-file',
    summary: 'Records for a tax audit',
    access: 'tax.export_audit_file',
    query: Period.extend({ entityId: Id.optional() }),
    response: z.object({ fileName: z.string(), content: z.string(), documents: z.int() }),
  }),
}
