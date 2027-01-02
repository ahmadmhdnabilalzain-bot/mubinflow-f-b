import { z } from 'zod'
import { ConnectorInfo, ConnectorValues } from '../shared/connectors.ts'
import { endpoint } from '../shared/endpoint.ts'
import {
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  inEitherLanguage,
  Name,
  NameInEitherLanguage,
  Ok,
  OptionalText,
} from '../shared/fields.ts'
import { Sending } from '../shared/sending.ts'
import { BaseUnitCode, Pack, PlasticItem, Storage } from '../stock/index.ts'

/** Public contract of the purchasing module: endpoints, schemas and types. */

const Money = z.int().min(0).max(100_000_000_00)
const Qty = z.int().min(0).max(1_000_000_000_000)
const Trn = z.string().regex(/^1\d{13}3$/, '15 digits, starting with 1 and ending with 3')

const supplierShape = {
  name: NameInEitherLanguage,
  nameAr: OptionalText,
  trn: Trn.nullish(),
  licenceNo: OptionalText,
  licenceExpiresOn: IsoDate.nullish(),
  /** Days after the bill date that payment is due. */
  termsDays: z.int().min(0).max(365).default(30),
  /** 0 is Sunday. Empty means any day. */
  deliveryDays: z.array(z.int().min(0).max(6)).default([]),
  leadDays: z.int().min(0).max(60).default(2),
  minOrderFils: Money.default(0),
  contactName: OptionalText,
  phone: OptionalText,
  email: z.email().nullish(),
  /** The language orders are written in when they are sent to this supplier. */
  orderLanguage: z.enum(['en', 'ar']).default('en'),
  status: z.enum(['active', 'archived']).default('active'),
  /** Whether the venue buys from them. Left out keeps what was there; a new supplier is approved. */
  approval: z.enum(['approved', 'pending', 'suspended']).optional(),
}
export const SupplierInput = inEitherLanguage(z.object(supplierShape))
export type SupplierInput = z.input<typeof SupplierInput>
export const Supplier = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  trn: z.string().nullable(),
  licenceNo: z.string().nullable(),
  licenceExpiresOn: IsoDate.nullable(),
  termsDays: z.int(),
  deliveryDays: z.array(z.int()),
  leadDays: z.int(),
  minOrderFils: z.int(),
  contactName: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  orderLanguage: z.enum(['en', 'ar']),
  status: z.enum(['active', 'archived']),
  approval: z.enum(['approved', 'pending', 'suspended']),
})
export type Supplier = z.infer<typeof Supplier>

export const SupplierPrice = z.object({
  id: Id,
  ingredientId: Id,
  ingredientName: z.string(),
  packName: z.string(),
  packQty: z.int(),
  priceFils: z.int(),
  validFrom: IsoDate,
})
export type SupplierPrice = z.infer<typeof SupplierPrice>
export const PriceInput = z.object({
  ingredientId: Id,
  packName: Name,
  packQty: Qty.min(1),
  priceFils: Money,
})

/** An ingredient as the buying screens need it. */
export const BuyIngredient = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  baseUnit: BaseUnitCode,
  storage: Storage,
  shelfLifeDays: z.int().nullable(),
  plasticItem: PlasticItem.nullable(),
  packs: z.array(Pack),
  /** Perishable: a recall must be able to find this delivery again. */
  traceable: z.boolean(),
  /** The newest price of each supplier who has one. Empty for whoever may not see prices. */
  prices: z.array(z.object({ supplierId: Id, packName: z.string(), packQty: z.int(), priceFils: Money })),
})
export type BuyIngredient = z.infer<typeof BuyIngredient>

/** Why something should not be bought. */
/** A supplier to be careful with: the licence has run out, or the venue has not approved them. */
export const LapsedSupplier = z.object({
  supplierId: Id,
  expiredOn: IsoDate.nullable(),
  approval: z.enum(['approved', 'pending', 'suspended']).default('approved'),
  blocks: z.boolean(),
})
export type LapsedSupplier = z.infer<typeof LapsedSupplier>

export const PlasticWarning = z.object({
  ingredientId: Id,
  /** A bag banned only when thinner than this, and whether its thickness is written down. */
  underMicrons: z.int().optional(),
  thicknessUnknown: z.boolean().optional(),
  since: IsoDate,
  scope: z.enum(['uae', 'emirate']),
  source: z.string(),
})
export type PlasticWarning = z.infer<typeof PlasticWarning>

export const PurchaseOrderLineInput = z.object({
  ingredientId: Id,
  packName: Name,
  packQty: Qty.min(1),
  /** Number of packs, in thousandths. */
  packs: Qty.min(1),
  priceFils: Money,
})
export const OrderInput = z.object({
  ...Sending,
  supplierId: Id,
  /** Why something is bought from a supplier whose licence has run out, where that is not allowed otherwise. */
  licenceOverride: OptionalText,
  /** Why a single-use item that is banned here is ordered all the same. */
  bannedOverride: OptionalText,
  expectedOn: IsoDate.nullish(),
  note: OptionalText,
  lines: z.array(PurchaseOrderLineInput).min(1).max(100),
})
export type OrderInput = z.input<typeof OrderInput>

export const RequestInput = z.object({
  note: OptionalText,
  lines: z
    .array(z.object({ ingredientId: Id, qty: Qty.min(1) }))
    .min(1)
    .max(100),
})
export type RequestInput = z.input<typeof RequestInput>

export const PurchaseRequest = z.object({
  id: Id,
  createdAt: IsoDateTime,
  by: z.string().nullable(),
  answeredBy: z.string().nullable(),
  status: z.enum(['open', 'ordered', 'declined']),
  note: z.string().nullable(),
  reason: z.string().nullable(),
  orderNumbers: z.array(z.int()),
  lines: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: z.enum(['g', 'ml', 'pc']),
      qty: z.int(),
    }),
  ),
})
export type PurchaseRequest = z.infer<typeof PurchaseRequest>

/** A supplier's goods that are with us on consignment. Quantities in milli base units. */
export const ConsignmentRow = z.object({
  ingredientId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  baseUnit: z.enum(['g', 'ml', 'pc']),
  supplierId: Id,
  supplierName: z.string(),
  supplierNameAr: z.string().nullable(),
  /** Still on the shelf, and not ours. */
  heldQty: z.int(),
  /** Used and not yet billed. */
  usedQty: z.int(),
  packName: z.string(),
  packQty: z.int(),
  priceFils: z.int(),
  /** What the used part comes to at the agreed price, without VAT. */
  owedFils: z.int(),
})
export type ConsignmentRow = z.infer<typeof ConsignmentRow>
export const ConsignmentReturnInput = z.object({
  supplierId: Id,
  lines: z
    .array(z.object({ ingredientId: Id, qty: Qty.min(1) }))
    .min(1)
    .max(100),
})
export type ConsignmentReturnInput = z.input<typeof ConsignmentReturnInput>

export const RebateInput = z.object({
  supplierId: Id,
  rateBp: z.int().min(1).max(10_000),
  fromDate: IsoDate,
  toDate: IsoDate.nullish(),
  minPurchasesFils: Money.default(0),
  note: OptionalText,
})
export type RebateInput = z.input<typeof RebateInput>
export const Rebate = z.object({
  id: Id,
  supplierId: Id,
  supplierName: z.string(),
  supplierNameAr: z.string().nullable(),
  rateBp: z.int(),
  fromDate: IsoDate,
  toDate: IsoDate.nullable(),
  minPurchasesFils: z.int(),
  note: z.string().nullable(),
  purchasesFils: z.int(),
  earnedFils: z.int(),
  receivedFils: z.int(),
  /** Below zero when a later credit took back purchases a rebate was already paid on. */
  owedFils: z.int(),
})
export type Rebate = z.infer<typeof Rebate>
export const RebateReceivedInput = z.object({
  date: IsoDate,
  netFils: Money.min(1),
  vatFils: Money.default(0),
  how: z.enum(['credit_note', 'money']),
  reference: OptionalText,
})
export type RebateReceivedInput = z.input<typeof RebateReceivedInput>

export const SupplierLink = z.object({
  /** The link itself is not kept, so it cannot be shown again. */
  active: z
    .object({
      createdAt: IsoDateTime,
      createdByName: z.string().nullable(),
      openedAt: IsoDateTime.nullable(),
      /** It no longer opens: unused too long, or the supplier was switched off. */
      ended: z.boolean(),
    })
    .nullable(),
})
export type SupplierLink = z.infer<typeof SupplierLink>

const SubmissionKind = z.enum(['confirm', 'change', 'delivery_note', 'bill', 'prices'])
const SubmissionStatus = z.enum(['new', 'accepted', 'declined'])

/** What a supplier sees on their own page. Nothing of any other supplier, and no prices of ours. */
export const SupplierPortal = z.object({
  companyName: z.string(),
  supplierName: z.string(),
  orders: z.array(
    z.object({
      id: Id,
      number: z.int(),
      branchName: z.string(),
      status: z.enum(['approved', 'sent', 'partly_received', 'received', 'cancelled']),
      expectedOn: IsoDate.nullable(),
      note: z.string().nullable(),
      confirmed: z.boolean(),
      lines: z.array(z.object({ id: Id, name: z.string(), packName: z.string(), packs: z.int() })),
    }),
  ),
  /** Their own price list. */
  prices: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      packName: z.string(),
      packQty: z.int(),
      priceFils: z.int(),
    }),
  ),
  sent: z.array(
    z.object({
      id: Id,
      at: IsoDateTime,
      kind: SubmissionKind,
      status: SubmissionStatus,
      reference: z.string().nullable(),
      reason: z.string().nullable(),
    }),
  ),
})
export type SupplierPortal = z.infer<typeof SupplierPortal>

export const PortalChangeInput = z.object({
  orderId: Id,
  lines: z
    .array(z.object({ orderLineId: Id, packs: Qty }))
    .max(100)
    .default([]),
  expectedOn: IsoDate.nullish(),
  note: OptionalText,
})
export type PortalChangeInput = z.input<typeof PortalChangeInput>
export const PortalPricesInput = z.object({
  lines: z
    .array(z.object({ ingredientId: Id, packName: Name, packQty: Qty.min(1), priceFils: Money }))
    .min(1)
    .max(200),
  note: OptionalText,
})
export type PortalPricesInput = z.input<typeof PortalPricesInput>

export const SupplierSubmission = z.object({
  id: Id,
  at: IsoDateTime,
  kind: SubmissionKind,
  status: SubmissionStatus,
  supplierId: Id,
  supplierName: z.string(),
  supplierNameAr: z.string().nullable(),
  orderNumber: z.int().nullable(),
  fileId: Id.nullable(),
  reference: z.string().nullable(),
  note: z.string().nullable(),
  reason: z.string().nullable(),
  expectedOn: IsoDate.nullable(),
  changes: z.array(z.object({ name: z.string(), packName: z.string(), was: z.int(), now: z.int() })),
  prices: z.array(z.object({ name: z.string(), packName: z.string(), priceFils: z.int() })),
})
export type SupplierSubmission = z.infer<typeof SupplierSubmission>

export const SupplierWatch = z.object({
  supplierId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  phone: z.string().nullable(),
  deliveries: z.int(),
  /** Of the value due, how much arrived. */
  fillBp: z.int().nullable(),
  late: z.int(),
  dated: z.int(),
  refused: z.int(),
  priceRiseBp: z.int().nullable(),
  /** Numbers of orders past their day with nothing delivered. */
  overdueOrders: z.array(z.int()),
  /** 0 to 100. Null until there is something to judge. */
  score: z.int().nullable(),
})
export type SupplierWatch = z.infer<typeof SupplierWatch>

export const OrderStatus = z.enum([
  'awaiting_approval',
  'approved',
  'sent',
  'partly_received',
  'received',
  'cancelled',
])
export const SendChannel = z.enum(['email', 'whatsapp'])
export type SendChannel = z.infer<typeof SendChannel>

/** One try at getting an order to the supplier, and what is known about it. */
export const OrderSend = z.object({
  id: Id,
  channel: SendChannel,
  recipient: z.string(),
  /** delivered and read are known for WhatsApp only. */
  status: z.enum(['queued', 'sending', 'sent', 'delivered', 'read', 'failed']),
  problem: z.string().nullable(),
  at: IsoDateTime,
  /** The supplier opened the link. Some mail programs open links by themselves. */
  openedAt: IsoDateTime.nullable(),
  /** The supplier pressed "We have this order". */
  confirmedAt: IsoDateTime.nullable(),
})
export type OrderSend = z.infer<typeof OrderSend>

export const SendingSettings = z.object({
  /** One of the companies listed in the state, or 'test'. */
  provider: z.string().max(40),
  /** What that company asks for. "http" uses url and token below instead. A secret left empty stays. */
  fields: ConnectorValues.default({}),
  url: z.string().trim().max(300).default(''),
  fromAddress: z.union([z.email(), z.literal('')]).default(''),
  fromName: z.string().trim().max(80).default(''),
  /** Left empty, the saved one stays. */
  token: z.string().max(300).default(''),
  /** The WhatsApp text Meta approved for writing to a supplier first. Empty when there is none. */
  whatsappTemplate: z.string().trim().max(120).default(''),
})
export type SendingSettings = z.input<typeof SendingSettings>

export const SendingState = z.object({
  provider: z.string().nullable(),
  values: ConnectorValues,
  /** The secrets already saved, by name. They are never sent back. */
  saved: z.array(z.string()),
  companies: z.array(ConnectorInfo),
  url: z.string(),
  fromAddress: z.string(),
  fromName: z.string(),
  hasToken: z.boolean(),
  whatsappTemplate: z.string(),
  /** The practice sender, which delivers nothing, is offered outside a live system. */
  testAvailable: z.boolean(),
})
export type SendingState = z.infer<typeof SendingState>

export const ReaderSettings = z.object({
  provider: z.enum(['claude', 'test']),
  /** Left empty, the saved one stays. */
  apiKey: z.string().max(300).default(''),
})
export type ReaderSettings = z.input<typeof ReaderSettings>
export const ReaderState = z.object({
  provider: z.enum(['claude', 'test']).nullable(),
  hasKey: z.boolean(),
  testAvailable: z.boolean(),
})
export type ReaderState = z.infer<typeof ReaderState>

export const DraftStatus = z.enum(['waiting', 'reading', 'ready', 'failed', 'posted', 'discarded'])
export const BillDraftSummary = z.object({
  id: Id,
  status: DraftStatus,
  problem: z.string().nullable(),
  supplierName: z.string().nullable(),
  number: z.string().nullable(),
  createdAt: IsoDateTime,
})
export type BillDraftSummary = z.infer<typeof BillDraftSummary>

/** What was read, joined to what is known. Money is in fils, quantities in milli base units. */
export const BillDraft = BillDraftSummary.extend({
  /** No file: the draft came from an e-invoice. */
  fileId: Id.nullable(),
  fileMime: z.string().nullable(),
  einvoiceId: Id.nullable(),
  /** Read by the practice reader, which invents an example for pictures. */
  practice: z.boolean(),
  /** No reading service: only the text the file itself carries was read. A photo or a scan gives no lines. */
  fromFile: z.boolean(),
  /** The supplier on the bill, when it is one of ours. */
  supplierId: Id.nullable(),
  printedSupplier: z.string().nullable(),
  printedTrn: z.string().nullable(),
  date: IsoDate.nullable(),
  printed: z.object({
    netFils: z.int().nullable(),
    vatFils: z.int().nullable(),
    totalFils: z.int().nullable(),
  }),
  lines: z.array(
    z.object({
      text: z.string(),
      quantity: z.number().nullable(),
      unit: z.string().nullable(),
      netFils: z.int().nullable(),
      vatFils: z.int().nullable(),
      account: z.string(),
      ingredientId: Id.nullable(),
      qty: z.int().nullable(),
      /** learned: chosen before for this wording. name: the ingredient is named in it. */
      how: z.enum(['learned', 'name', 'none']),
      /** A delivery line of this supplier, not yet billed, for the same ingredient. */
      receiptLineId: Id.nullable(),
    }),
  ),
})
export type BillDraft = z.infer<typeof BillDraft>

/** Each supplier's newest price of one ingredient, cheapest for the same quantity first. */
export const SupplierChoice = z.object({ preferredId: Id.nullable(), backupId: Id.nullable() })
export const PriceComparison = z.object({
  ingredientId: Id,
  ...SupplierChoice.shape,
  name: z.string(),
  nameAr: z.string().nullable(),
  baseUnit: z.enum(['g', 'ml', 'pc']),
  offers: z.array(
    z.object({
      supplierId: Id,
      supplierName: z.string(),
      supplierNameAr: z.string().nullable(),
      packName: z.string(),
      packQty: z.int(),
      priceFils: z.int(),
      since: IsoDate,
      /** What a kilogram, a litre or a piece costs at this price. */
      unitFils: z.int(),
      /** How much dearer than the cheapest, in basis points. */
      overBp: z.int(),
    }),
  ),
})
export type PriceComparison = z.infer<typeof PriceComparison>

export const SupplierOrderView = z.object({
  number: z.int(),
  companyName: z.string(),
  branchName: z.string(),
  supplierName: z.string(),
  language: z.enum(['en', 'ar']),
  expectedOn: IsoDate.nullable(),
  note: z.string().nullable(),
  cancelled: z.boolean(),
  confirmedAt: IsoDateTime.nullable(),
  lines: z.array(z.object({ name: z.string(), packName: z.string(), packs: z.int() })),
})
export type SupplierOrderView = z.infer<typeof SupplierOrderView>

export const PurchaseOrder = z.object({
  id: Id,
  number: z.int(),
  supplierId: Id,
  supplierName: z.string(),
  supplierNameAr: z.string().nullable(),
  status: OrderStatus,
  createdAt: IsoDateTime,
  expectedOn: IsoDate.nullable(),
  note: z.string().nullable(),
  totalFils: z.int(),
  lines: z.array(
    PurchaseOrderLineInput.extend({
      id: Id,
      ingredientName: z.string(),
      ingredientNameAr: z.string().nullable(),
      receivedQty: z.int(),
      /** What arrived against this line in place of what was ordered. It counts towards the line. */
      substitutes: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int() })),
    }),
  ),
  /** Newest first. */
  sends: z.array(OrderSend),
})
export type PurchaseOrder = z.infer<typeof PurchaseOrder>

export const StandingOrder = z.object({
  id: Id,
  supplierId: Id,
  supplierName: z.string(),
  supplierNameAr: z.string().nullable(),
  /** 0 is Sunday. */
  weekdays: z.array(z.int().min(0).max(6)),
  lines: z.array(
    z.object({
      ingredientName: z.string(),
      ingredientNameAr: z.string().nullable(),
      packName: z.string(),
      packs: z.int(),
    }),
  ),
})
export type StandingOrder = z.infer<typeof StandingOrder>

export const OrderSuggestion = z.object({
  supplier: Supplier.nullable(),
  lines: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: BaseUnitCode,
      onHandQty: z.int(),
      reorderQty: z.int(),
      onOrderQty: z.int(),
      packName: z.string(),
      packQty: z.int(),
      packs: z.int(),
      priceFils: z.int(),
      /** Why this supplier: the cheapest by quantity of those with a price. Null when nobody has one. */
      why: z
        .object({
          suppliers: z.int(),
          /** The next cheapest, and how much more it asks for the same quantity. */
          nextName: z.string().nullable(),
          nextNameAr: z.string().nullable(),
          nextMorePercent: z.int().nullable(),
          /** Set when the buyer's choice put this supplier first, whatever the price. */
          chosen: z.enum(['preferred', 'backup']).nullable(),
        })
        .nullable(),
    }),
  ),
  totalFils: z.int(),
})
export type OrderSuggestion = z.infer<typeof OrderSuggestion>

/** What to order from one supplier tonight, and the figures behind each line. Quantities in milli base units. */
export const TonightOrder = z.object({
  supplier: Supplier.nullable(),
  arrivesOn: IsoDate,
  /** The goods must last until this day. */
  until: IsoDate,
  totalFils: z.int(),
  /** Above zero: nothing more could be added without waste, and the supplier's minimum is not met. */
  shortOfMinimumFils: z.int(),
  /** Public holidays in the days the goods must last, and whether any of them falls in Ramadan. */
  holidays: z.array(z.object({ date: IsoDate, name: z.string(), nameAr: z.string() })),
  ramadan: z.boolean(),
  lines: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: BaseUnitCode,
      packName: z.string(),
      packQty: z.int(),
      packs: z.int(),
      priceFils: z.int(),
      why: z.object({
        usualQty: z.int(),
        extraQty: z.int(),
        extraGuests: z.int(),
        keepQty: z.int(),
        haveQty: z.int(),
        onOrderQty: z.int(),
        /** Same weekdays the usual use rests on; 0 means it is too new to know. */
        weeks: z.int(),
        toppedUpPacks: z.int(),
        eventQty: z.int(),
        seasonQty: z.int(),
      }),
    }),
  ),
})
export type TonightOrder = z.infer<typeof TonightOrder>

export const ReceiptLineInput = z.object({
  ingredientId: Id,
  orderLineId: Id.nullish(),
  packName: Name,
  packQty: Qty.min(1),
  /** Packs accepted, in thousandths. */
  packs: Qty,
  /** Price of one pack without VAT. Left out by somebody who may not see prices. */
  priceFils: Money.nullish(),
  batchCode: OptionalText,
  expiresOn: IsoDate.nullish(),
  temperatureTenthC: z.int().min(-600).max(1000).nullish(),
  /** Packs given free on top of those paid for. */
  freePacks: Qty.default(0),
  /** Left with us: ours, and billed, only once used. */
  consigned: z.boolean().default(false),
  /** Packs sent back at the door. */
  refusedPacks: Qty.default(0),
  refuseReason: OptionalText,
})
export const ReceiptInput = z.object({
  ...Sending,
  supplierId: Id,
  /** Why goods are taken from a supplier whose licence has run out. */
  licenceOverride: OptionalText,
  /** Why a banned single-use item is taken in, when no order already allowed it. */
  bannedOverride: OptionalText,
  orderId: Id.nullish(),
  /** The delivery note number. */
  reference: OptionalText,
  photoFileId: Id.nullish(),
  note: OptionalText,
  lines: z.array(ReceiptLineInput).min(1).max(100),
})
export type ReceiptInput = z.input<typeof ReceiptInput>

export const ReceiptLine = z.object({
  id: Id,
  ingredientId: Id,
  ingredientName: z.string(),
  ingredientNameAr: z.string().nullable(),
  orderLineId: Id.nullable(),
  packName: z.string(),
  packQty: z.int(),
  packs: z.int(),
  priceFils: z.int(),
  valueFils: z.int(),
  expiresOn: IsoDate.nullable(),
  temperatureTenthC: z.int().nullable(),
  refusedPacks: z.int(),
  refuseReason: z.string().nullable(),
  freePacks: z.int(),
  consigned: z.boolean(),
  /** The ordered ingredient, when something else came in its place. */
  insteadOf: z.string().nullable(),
  insteadOfAr: z.string().nullable(),
})
export const Receipt = z.object({
  id: Id,
  number: z.int(),
  supplierId: Id,
  supplierName: z.string(),
  supplierNameAr: z.string().nullable(),
  orderId: Id.nullable(),
  reference: z.string().nullable(),
  photoFileId: Id.nullable(),
  receivedOn: IsoDate,
  valueFils: z.int(),
  billed: z.boolean(),
  lines: z.array(ReceiptLine),
})
export type Receipt = z.infer<typeof Receipt>

export const ReceivingOrder = PurchaseOrder.pick({
  id: true,
  number: true,
  supplierId: true,
  supplierName: true,
  supplierNameAr: true,
}).extend({
  lines: z.array(
    PurchaseOrderLineInput.pick({ ingredientId: true, packName: true, packQty: true, packs: true }).extend({
      id: Id,
      receivedQty: z.int(),
      priceFils: Money.nullable(),
    }),
  ),
})
export type ReceivingOrder = z.infer<typeof ReceivingOrder>

export const ReceivingBoard = z.object({
  /** Whether this person sees what things cost. */
  prices: z.boolean(),
  /** What the plastics rules ban here, and suppliers whose licence has run out. */
  banned: z.array(PlasticWarning),
  lapsedSuppliers: z.array(LapsedSupplier),
  suppliers: z.array(Supplier.pick({ id: true, name: true, nameAr: true })),
  ingredients: z.array(BuyIngredient),
  /** Those waiting for a delivery. */
  orders: z.array(ReceivingOrder),
  receipts: z.array(
    Receipt.pick({
      id: true,
      supplierName: true,
      supplierNameAr: true,
      receivedOn: true,
      photoFileId: true,
      billed: true,
    }).extend({
      valueFils: z.int().nullable(),
      number: z.int(),
      /** What came and what was sent back. */
      lines: z.array(
        ReceiptLine.pick({ packName: true, refuseReason: true, refusedPacks: true, consigned: true }).extend({
          name: z.string(),
          nameAr: z.string().nullable(),
          /** Packs taken in, free ones with them, in thousandths. */
          packs: z.int(),
        }),
      ),
    }),
  ),
})
export type ReceivingBoard = z.infer<typeof ReceivingBoard>

/** Accounts a bill line can go to. "stock" is for ingredients and packaging. */
export const EXPENSE_ACCOUNTS = [
  'stock',
  'rent',
  'utilities',
  'cleaning',
  'maintenance',
  'equipment',
  'marketing',
  'licences',
  'delivery',
  'returnables',
  'other',
] as const
export const ExpenseAccount = z.enum(EXPENSE_ACCOUNTS)

export const BillLineInput = z.object({
  account: ExpenseAccount,
  description: Name,
  ingredientId: Id.nullish(),
  /** Quantity billed in milli base units. */
  qty: Qty.nullish(),
  netFils: Money,
  vatFils: Money,
  /** Whether the VAT of this line may be claimed back. */
  claimVat: z.boolean().default(true),
  receiptLineId: Id.nullish(),
  /** Given free on top of qty, when goods are taken in with the bill. */
  freeQty: Qty.nullish(),
  /** Pays for goods that are here on consignment and were used. */
  consigned: z.boolean().default(false),
  /** Which line of the draft this came from, counted from 0, so that the choice is remembered. */
  readLine: z.int().min(0).max(499).nullish(),
  /** Equipment only: how long it is used. Left out, five years. */
  writeOffMonths: z.int().min(1).max(120).nullish(),
})
export const BillInput = z
  .object({
    supplierId: Id,
    number: z.string().trim().min(1).max(60),
    date: IsoDate,
    dueDate: IsoDate.nullish(),
    fileId: Id.nullish(),
    note: OptionalText,
    /** The received e-invoice this bill was made from. */
    einvoiceId: Id.nullish(),
    /** The draft this was checked from. A draft becomes a bill once. */
    draftId: Id.nullish(),
    /** The supplier charged no VAT and the business declares it: goods brought in, or a service from abroad. */
    reverseCharge: z.enum(['goods_import', 'services']).nullish(),
    /** Stock lines without a delivery record are added to stock now. */
    receiveNow: z.boolean().default(false),
    lines: z.array(BillLineInput).min(1).max(200),
  })
  .refine((b) => b.lines.every((l) => l.account !== 'stock' || (l.ingredientId && l.qty)), {
    path: ['lines'],
    message: 'Say which ingredient and how much',
  })
  .refine((b) => !b.reverseCharge || b.lines.every((l) => l.vatFils === 0), {
    path: ['lines'],
    message: 'Enter the amounts without VAT: you declare it yourself',
  })
export type BillInput = z.input<typeof BillInput>

export const SupplierBill = z.object({
  id: Id,
  supplierId: Id,
  supplierName: z.string(),
  supplierNameAr: z.string().nullable(),
  number: z.string(),
  date: IsoDate,
  dueDate: IsoDate,
  fileId: Id.nullable(),
  netFils: z.int(),
  vatFils: z.int(),
  totalFils: z.int(),
  recoverableVatFils: z.int(),
  paidFils: z.int(),
  creditedFils: z.int(),
  status: z.enum(['open', 'part_paid', 'paid']),
})
export type SupplierBill = z.infer<typeof SupplierBill>

export const BillDetail = SupplierBill.extend({
  note: z.string().nullable(),
  /** The business declares the VAT itself. */
  reverseCharge: z.enum(['goods_import', 'services']).nullable(),
  lines: z.array(
    z.object({
      id: Id,
      account: ExpenseAccount,
      description: z.string(),
      ingredientId: Id.nullable(),
      qty: z.int().nullable(),
      netFils: z.int(),
      vatFils: z.int(),
      claimVat: z.boolean(),
      writeOffMonths: z.int().nullable(),
      /** Billed minus received. Null when there is no delivery to compare with. */
      qtyDifference: z.int().nullable(),
      priceDifferenceFils: z.int().nullable(),
      /** Billed more (positive) or less than the price on the purchase order. */
      orderDifferenceFils: z.int().nullable(),
    }),
  ),
  credits: z.array(
    z.object({ id: Id, number: z.string(), date: IsoDate, totalFils: z.int(), reason: z.string() }),
  ),
})
export type BillDetail = z.infer<typeof BillDetail>

export const CreditInput = z.object({
  number: z.string().trim().min(1).max(60),
  date: IsoDate,
  reason: Name,
  lines: z
    .array(
      z.object({
        billLineId: Id,
        netFils: Money,
        vatFils: Money,
        /** Quantity going back to the supplier, if goods are returned. */
        returnedQty: Qty.default(0),
      }),
    )
    .min(1),
})
export type CreditInput = z.input<typeof CreditInput>

export const BuyingSettings = z.object({
  /** Orders above this need approval. Null means never. */
  approvalAboveFils: Money.nullable(),
  /**
   * A bill that asks more than this many percent above the ordered price needs a manager before it is saved. Null means
   * the difference is only shown.
   */
  billAboveOrderPercent: z.int().min(0).max(1_000).nullable().default(null),
  /** How much more (or, below zero, less) is used on public holidays and in Ramadan than on an ordinary day. */
  holidayPercent: z.int().min(-90).max(300).default(0),
  ramadanPercent: z.int().min(-90).max(300).default(0),
})
/** Only what is given changes. */
export const BuyingSettingsChange = z.object({
  approvalAboveFils: Money.nullable().optional(),
  billAboveOrderPercent: z.int().min(0).max(1_000).nullable().optional(),
  holidayPercent: z.int().min(-90).max(300).optional(),
  ramadanPercent: z.int().min(-90).max(300).optional(),
})

export const SupplierImportRow = z
  .object(supplierShape)
  .pick({
    name: true,
    nameAr: true,
    trn: true,
    licenceNo: true,
    contactName: true,
    phone: true,
    email: true,
  })
  .extend({
    // No default here: an empty cell must keep what is already known.
    termsDays: supplierShape.termsDays.unwrap().optional(),
  })
  // The English name is not filled in here: a row with the Arabic one alone must not replace a known English name.
  .refine((r) => r.name !== '' || Boolean(r.nameAr), { path: ['name'], message: 'name_needed' })

const view = 'purchasing.view' as const
/* Containers that go back to the supplier, with the deposit that comes back with them. */

export const CONTAINER_KINDS = ['keg', 'crate', 'gas', 'bottle', 'other'] as const

export const ReturnableInput = z.object({
  supplierId: Id,
  name: Name,
  nameAr: OptionalText,
  kind: z.enum(CONTAINER_KINDS),
  /** What the supplier asks for each one. Zero when none. */
  depositFils: Money,
  /** Remind when one has stayed longer. Null: never. */
  returnDays: z.int().min(1).max(730).nullish(),
  status: z.enum(['active', 'archived']).default('active'),
})

const count = z.int().min(1).max(10_000)
export const ContainerReceipt = z.object({
  /** One number for one tap, so that a second changes nothing. */
  moveId: Id,
  returnableId: Id,
  qty: count,
  /** The bill that asks the deposit for them. Without one, they came with no deposit. */
  billId: Id.nullish(),
})
export const ContainerReturn = z.object({ moveId: Id, returnableId: Id, qty: count, note: OptionalText })
export const ContainerCount = z.object({
  moveId: Id,
  returnableId: Id,
  counted: z.int().min(0).max(10_000),
  note: OptionalText,
})
export const ContainerSettlement = z
  .object({
    moveId: Id,
    supplierId: Id,
    fils: Money.min(1),
    how: z.enum(['bill', 'bank', 'cash']),
    billId: Id.nullish(),
  })
  .refine((v) => v.how !== 'bill' || v.billId, { path: ['billId'], message: 'Choose the bill' })

export const ReturnableBoard = z.object({
  kinds: z.array(
    z.object({
      id: Id,
      supplierId: Id,
      supplierName: z.string(),
      name: z.string(),
      nameAr: z.string().nullable(),
      kind: z.enum(CONTAINER_KINDS),
      depositFils: Money,
      returnDays: z.int().nullable(),
      status: z.enum(['active', 'archived']),
      heldQty: z.int(),
      heldFils: Money,
      oldestOn: IsoDate.nullable(),
      overdue: z.boolean(),
    }),
  ),
  /** Deposits of what went back, not yet given back by the supplier. */
  claims: z.array(
    z.object({
      supplierId: Id,
      supplierName: z.string(),
      fils: Money,
      bills: z.array(z.object({ id: Id, number: z.string(), date: IsoDate, openFils: Money })),
    }),
  ),
  /** Bills that ask a deposit for containers nobody has recorded yet. */
  billsToRecord: z.array(
    z.object({
      billId: Id,
      supplierId: Id,
      number: z.string(),
      date: IsoDate,
      depositFils: Money,
      recordedFils: Money,
    }),
  ),
})
export type ReturnableBoard = z.infer<typeof ReturnableBoard>

export const ThawPlanWhen = z.enum(['today', 'tomorrow'])

export const ThawPlan = z.object({
  day: IsoDate,
  bookedGuests: z.int(),
  holiday: z.object({ name: z.string(), nameAr: z.string() }).nullable(),
  ramadan: z.boolean(),
  lines: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: z.enum(['g', 'ml', 'pc']),
      /** thaw: from the freezer to the fridge. make: a prepared item to have ready. */
      task: z.enum(['thaw', 'make']),
      /** Milli base units. */
      qty: z.int(),
      needQty: z.int(),
      haveQty: z.int(),
      /** The stock holds less than the day needs. */
      short: z.boolean(),
      extraGuests: z.int(),
      shelfLifeDays: z.int().nullable(),
      doneBy: z.string().nullable(),
    }),
  ),
})
export type ThawPlan = z.infer<typeof ThawPlan>

export const purchasingApi = {
  prepPlan: endpoint({
    method: 'GET',
    path: '/purchasing/prep-plan',
    summary: 'What to thaw and make ahead for today or tomorrow',
    access: 'stock.waste',
    scope: 'branch',
    query: z.object({ when: ThawPlanWhen.default('tomorrow') }),
    response: ThawPlan,
  }),
  tickPrep: endpoint({
    method: 'PUT',
    path: '/purchasing/prep-plan/:ingredientId',
    summary: 'Tick a line of the plan as done, or take the tick off',
    access: 'stock.waste',
    scope: 'branch',
    params: z.object({ ingredientId: Id }),
    body: z.object({ day: IsoDate, done: z.boolean() }),
    response: z.object({ ok: z.literal(true) }),
  }),
  suppliers: endpoint({
    method: 'GET',
    path: '/purchasing/suppliers',
    summary: 'Suppliers',
    access: view,
    response: z.array(Supplier),
  }),
  saveSupplier: endpoint({
    method: 'PUT',
    path: '/purchasing/suppliers/:id',
    summary: 'Add or change a supplier',
    access: 'purchasing.suppliers',
    params: IdParams,
    body: SupplierInput,
    response: Supplier,
  }),
  importSuppliers: endpoint({
    method: 'POST',
    path: '/purchasing/suppliers/import',
    summary: 'Import suppliers from a sheet',
    access: 'purchasing.suppliers',
    wholeCompany: true,
    body: z.object({ rows: z.array(SupplierImportRow).min(1).max(1000) }),
    response: z.object({ created: z.int(), updated: z.int() }),
  }),
  prices: endpoint({
    method: 'GET',
    path: '/purchasing/suppliers/:id/prices',
    summary: 'Price list of a supplier with its history',
    access: view,
    params: IdParams,
    response: z.array(SupplierPrice),
  }),
  savePrice: endpoint({
    method: 'POST',
    path: '/purchasing/suppliers/:id/prices',
    summary: 'Add a price',
    access: 'purchasing.suppliers',
    params: IdParams,
    body: PriceInput,
    response: Ok,
  }),
  ingredients: endpoint({
    method: 'GET',
    path: '/purchasing/ingredients',
    summary: 'What can be bought',
    access: view,
    scope: 'branch',
    response: z.object({
      ingredients: z.array(BuyIngredient),
      banned: z.array(PlasticWarning),
      /** Suppliers whose licence has run out, and whether that stops buying from them in this emirate. */
      lapsedSuppliers: z.array(LapsedSupplier),
    }),
  }),

  suggestions: endpoint({
    method: 'GET',
    path: '/purchasing/suggestions',
    summary: 'What to order, by supplier',
    access: view,
    scope: 'branch',
    response: z.array(OrderSuggestion),
  }),
  tonight: endpoint({
    method: 'GET',
    path: '/purchasing/tonight',
    summary: 'What to order tonight, from bookings, past weekdays and stock',
    access: view,
    scope: 'branch',
    response: z.array(TonightOrder),
  }),
  requests: endpoint({
    method: 'GET',
    path: '/purchasing/requests',
    summary: 'What was asked to be bought, and what can be asked for',
    access: 'purchasing.request',
    scope: 'branch',
    response: z.object({
      requests: z.array(PurchaseRequest),
      ingredients: z.array(
        z.object({
          id: Id,
          name: z.string(),
          nameAr: z.string().nullable(),
          baseUnit: z.enum(['g', 'ml', 'pc']),
        }),
      ),
    }),
  }),
  createRequest: endpoint({
    method: 'POST',
    path: '/purchasing/requests',
    summary: 'Ask for something to be bought',
    access: 'purchasing.request',
    scope: 'branch',
    body: RequestInput,
    response: Ok,
  }),
  orderRequest: endpoint({
    method: 'POST',
    path: '/purchasing/requests/:id/order',
    summary: 'Make purchase orders from a request',
    access: 'purchasing.order',
    scope: 'branch',
    params: IdParams,
    response: z.object({ orderNumbers: z.array(z.int()) }),
  }),
  declineRequest: endpoint({
    method: 'POST',
    path: '/purchasing/requests/:id/decline',
    summary: 'Say no to a request, and why',
    access: 'purchasing.order',
    scope: 'branch',
    params: IdParams,
    body: z.object({ reason: Name }),
    response: Ok,
  }),
  consignment: endpoint({
    method: 'GET',
    path: '/purchasing/consignment',
    summary: 'Goods of suppliers that are here on consignment, and what of them was used',
    access: 'purchasing.view',
    scope: 'branch',
    response: z.array(ConsignmentRow),
  }),
  returnConsigned: endpoint({
    method: 'POST',
    path: '/purchasing/consignment/return',
    summary: 'Give unused consigned goods back',
    access: 'purchasing.receive',
    scope: 'branch',
    body: ConsignmentReturnInput,
    response: Ok,
  }),
  rebates: endpoint({
    method: 'GET',
    path: '/purchasing/rebates',
    summary: 'Rebates agreed with suppliers: earned, received and still owed',
    access: 'purchasing.view',
    only: 'cloud',
    response: z.array(Rebate),
  }),
  addRebate: endpoint({
    method: 'POST',
    path: '/purchasing/rebates',
    summary: 'Write down a rebate a supplier agreed to',
    access: 'purchasing.suppliers',
    only: 'cloud',
    wholeCompany: true,
    body: RebateInput,
    response: Ok,
  }),
  endRebate: endpoint({
    method: 'POST',
    path: '/purchasing/rebates/:id/end',
    summary: 'Stop a rebate agreement after a day',
    access: 'purchasing.suppliers',
    only: 'cloud',
    wholeCompany: true,
    params: IdParams,
    body: z.object({ toDate: IsoDate }),
    response: Ok,
  }),
  receiveRebate: endpoint({
    method: 'POST',
    path: '/purchasing/rebates/:id/received',
    summary: 'Record a rebate that came, by credit note or in money',
    access: 'purchasing.bills',
    only: 'cloud',
    wholeCompany: true,
    params: IdParams,
    body: RebateReceivedInput,
    response: Ok,
  }),
  supplierLink: endpoint({
    method: 'GET',
    path: '/purchasing/suppliers/:id/link',
    summary: 'Whether a supplier has a page of their own',
    access: 'purchasing.suppliers',
    only: 'cloud',
    params: IdParams,
    response: SupplierLink,
  }),
  makeSupplierLink: endpoint({
    method: 'POST',
    path: '/purchasing/suppliers/:id/link',
    summary: 'Make a new link for a supplier. The old one stops working',
    access: 'purchasing.suppliers',
    only: 'cloud',
    wholeCompany: true,
    params: IdParams,
    response: z.object({ url: z.string() }),
  }),
  revokeSupplierLink: endpoint({
    method: 'DELETE',
    path: '/purchasing/suppliers/:id/link',
    summary: 'Withdraw a supplier link',
    access: 'purchasing.suppliers',
    only: 'cloud',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  submissions: endpoint({
    method: 'GET',
    path: '/purchasing/submissions',
    summary: 'What suppliers sent from their pages',
    access: 'purchasing.view',
    only: 'cloud',
    response: z.array(SupplierSubmission),
  }),
  answerSubmission: endpoint({
    method: 'POST',
    path: '/purchasing/submissions/:id',
    summary: 'Accept or decline what a supplier sent',
    access: 'purchasing.order',
    scope: 'branch',
    only: 'cloud',
    params: IdParams,
    body: z.object({ accept: z.boolean(), reason: OptionalText }),
    response: z.object({ draftId: Id.nullable() }),
  }),
  portal: endpoint({
    method: 'GET',
    path: '/purchasing/public/portal/:token',
    summary: "A supplier's own page",
    access: 'public',
    limit: { max: 120, minutes: 1 },
    params: z.object({ token: z.string().max(200) }),
    response: SupplierPortal,
  }),
  portalConfirm: endpoint({
    method: 'POST',
    path: '/purchasing/public/portal/:token/confirm',
    summary: 'The supplier confirms an order',
    access: 'public',
    limit: { max: 30, minutes: 1 },
    params: z.object({ token: z.string().max(200) }),
    body: z.object({ orderId: Id }),
    response: SupplierPortal,
  }),
  portalChange: endpoint({
    method: 'POST',
    path: '/purchasing/public/portal/:token/change',
    summary: 'The supplier proposes a change to an order',
    access: 'public',
    limit: { max: 30, minutes: 1 },
    params: z.object({ token: z.string().max(200) }),
    body: PortalChangeInput,
    response: SupplierPortal,
  }),
  portalPrices: endpoint({
    method: 'POST',
    path: '/purchasing/public/portal/:token/prices',
    summary: 'The supplier proposes new prices',
    access: 'public',
    limit: { max: 30, minutes: 1 },
    params: z.object({ token: z.string().max(200) }),
    body: PortalPricesInput,
    response: SupplierPortal,
  }),
  orders: endpoint({
    method: 'GET',
    path: '/purchasing/orders',
    summary: 'Purchase orders of this branch',
    access: view,
    scope: 'branch',
    response: z.array(PurchaseOrder),
  }),
  order: endpoint({
    method: 'GET',
    path: '/purchasing/orders/:id',
    summary: 'One purchase order',
    access: view,
    scope: 'branch',
    params: IdParams,
    response: PurchaseOrder.extend({ supplier: Supplier, branchName: z.string(), companyName: z.string() }),
  }),
  createOrder: endpoint({
    method: 'POST',
    path: '/purchasing/orders',
    summary: 'Make a purchase order',
    access: 'purchasing.order',
    scope: 'branch',
    body: OrderInput,
    /** `again`: this form had already been saved, and this is that order. */
    response: PurchaseOrder.extend({ again: z.boolean().optional() }),
  }),
  moveOrder: endpoint({
    method: 'POST',
    path: '/purchasing/orders/:id',
    summary: 'Approve, mark as sent, or cancel',
    access: 'purchasing.order',
    scope: 'branch',
    params: IdParams,
    /** close: nothing more is coming of an order that arrived only in part. */
    body: z.object({ action: z.enum(['approve', 'sent', 'cancel', 'close']) }),
    response: PurchaseOrder,
  }),
  standingOrders: endpoint({
    method: 'GET',
    path: '/purchasing/standing-orders',
    summary: 'Orders that repeat by themselves',
    access: view,
    scope: 'branch',
    response: z.array(StandingOrder),
  }),
  repeatOrder: endpoint({
    method: 'POST',
    path: '/purchasing/orders/:id/repeat',
    summary: 'Make this order again on chosen weekdays',
    access: 'purchasing.order',
    scope: 'branch',
    params: IdParams,
    body: z.object({ weekdays: z.array(z.int().min(0).max(6)).min(1).max(7) }),
    response: Ok,
  }),
  stopStandingOrder: endpoint({
    method: 'POST',
    path: '/purchasing/standing-orders/:id/stop',
    summary: 'Stop an order from repeating',
    access: 'purchasing.order',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  sendOrder: endpoint({
    method: 'POST',
    path: '/purchasing/orders/:id/send',
    summary: 'Send an order to the supplier by email or WhatsApp',
    access: 'purchasing.order',
    scope: 'branch',
    params: IdParams,
    body: z.object({ channel: SendChannel }),
    response: PurchaseOrder,
  }),
  channels: endpoint({
    method: 'GET',
    path: '/purchasing/channels',
    summary: 'Which ways of sending this branch has',
    access: view,
    scope: 'branch',
    response: z.object({ email: z.boolean(), whatsapp: z.boolean(), reader: z.boolean() }),
  }),
  sending: endpoint({
    method: 'GET',
    path: '/purchasing/sending',
    summary: 'How orders are sent',
    access: 'purchasing.approve_order',
    only: 'cloud',
    response: SendingState,
  }),
  saveSending: endpoint({
    method: 'PUT',
    path: '/purchasing/sending',
    summary: 'Change how orders are sent',
    // A key of the company, and where it is sent.
    access: 'identity.manage_company',
    wholeCompany: true,
    only: 'cloud',
    body: SendingSettings,
    /** The list of companies names which fields are secret: kept from the replay store to be safe. */
    secret: true,
    response: SendingState,
  }),
  reader: endpoint({
    method: 'GET',
    path: '/purchasing/reader',
    summary: 'How bills are read',
    access: 'purchasing.approve_order',
    only: 'cloud',
    response: ReaderState,
  }),
  saveReader: endpoint({
    method: 'PUT',
    path: '/purchasing/reader',
    summary: 'Change how bills are read',
    // A key of the company, and where it is sent.
    access: 'identity.manage_company',
    wholeCompany: true,
    only: 'cloud',
    body: ReaderSettings,
    response: ReaderState,
  }),
  supplierWatch: endpoint({
    method: 'GET',
    path: '/purchasing/supplier-watch',
    summary: 'How each supplier has served in the last three months',
    access: 'purchasing.view',
    response: z.array(SupplierWatch),
  }),
  savePreference: endpoint({
    method: 'PUT',
    path: '/purchasing/preferences/:id',
    summary: 'Whom an ingredient is bought from first, and as backup',
    access: 'purchasing.suppliers',
    wholeCompany: true,
    params: IdParams,
    body: SupplierChoice,
    response: Ok,
  }),
  priceComparison: endpoint({
    method: 'GET',
    path: '/purchasing/price-comparison',
    summary: 'What each supplier asks for the same ingredient',
    access: 'purchasing.view',
    response: z.array(PriceComparison),
  }),
  billDrafts: endpoint({
    method: 'GET',
    path: '/purchasing/bill-drafts',
    summary: 'Bills being read or waiting to be checked',
    access: 'purchasing.bills',
    scope: 'branch',
    response: z.array(BillDraftSummary),
  }),
  readBill: endpoint({
    method: 'POST',
    path: '/purchasing/bill-drafts',
    summary: 'Read a picture or PDF of a bill',
    access: 'purchasing.bills',
    scope: 'branch',
    body: z.object({ fileId: Id }),
    response: z.object({ id: Id }),
  }),
  billDraft: endpoint({
    method: 'GET',
    path: '/purchasing/bill-drafts/:id',
    summary: 'What was read from one bill',
    access: 'purchasing.bills',
    scope: 'branch',
    params: IdParams,
    /** The supplier the person chose, when the bill did not say. */
    query: z.object({ supplierId: Id.optional() }),
    response: BillDraft,
  }),
  moveDraft: endpoint({
    method: 'POST',
    path: '/purchasing/bill-drafts/:id',
    summary: 'Read again, or throw away',
    access: 'purchasing.bills',
    scope: 'branch',
    params: IdParams,
    body: z.object({ action: z.enum(['retry', 'discard']) }),
    response: Ok,
  }),

  supplierOrder: endpoint({
    method: 'GET',
    path: '/purchasing/public/orders/:token',
    summary: 'The order a supplier was sent',
    access: 'public',
    limit: { max: 120, minutes: 1 },
    params: z.object({ token: z.string().max(200) }),
    response: SupplierOrderView,
  }),
  confirmOrder: endpoint({
    method: 'POST',
    path: '/purchasing/public/orders/:token',
    summary: 'The supplier says the order has arrived',
    access: 'public',
    limit: { max: 30, minutes: 1 },
    params: z.object({ token: z.string().max(200) }),
    response: SupplierOrderView,
  }),

  settings: endpoint({
    method: 'GET',
    path: '/purchasing/settings',
    summary: 'Buying rules',
    access: view,
    response: BuyingSettings,
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/purchasing/settings',
    summary: 'Change buying rules',
    access: 'purchasing.approve_order',
    wholeCompany: true,
    only: 'cloud',
    body: BuyingSettingsChange,
    response: BuyingSettings,
  }),

  receipts: endpoint({
    method: 'GET',
    path: '/purchasing/receipts',
    summary: 'Deliveries received by this branch',
    access: view,
    scope: 'branch',
    response: z.array(Receipt),
  }),
  receiving: endpoint({
    method: 'GET',
    path: '/purchasing/receiving',
    summary: 'What a delivery is received against, without prices for those who may not see them',
    access: 'purchasing.receive',
    scope: 'branch',
    response: ReceivingBoard,
  }),
  receive: endpoint({
    method: 'POST',
    path: '/purchasing/receipts',
    summary: 'Record a delivery',
    access: 'purchasing.receive',
    scope: 'branch',
    body: ReceiptInput,
    response: z.object({
      id: Id,
      valueFils: z.int().nullable(),
      /** Set when this form had already been saved: what is there. */
      already: z.object({ number: z.int(), lines: z.array(z.string()), at: IsoDateTime }).optional(),
    }),
  }),

  returnables: endpoint({
    method: 'GET',
    path: '/purchasing/returnables',
    summary: 'Containers held by this branch and what suppliers owe back for them',
    access: view,
    scope: 'branch',
    response: ReturnableBoard,
  }),
  saveReturnable: endpoint({
    method: 'PUT',
    path: '/purchasing/returnables/:id',
    summary: 'Add or change a kind of container',
    access: 'purchasing.suppliers',
    scope: 'branch',
    params: IdParams,
    body: ReturnableInput,
    response: Ok,
  }),
  receiveReturnables: endpoint({
    method: 'POST',
    path: '/purchasing/returnables/received',
    summary: 'Containers that came',
    access: 'purchasing.receive',
    scope: 'branch',
    body: ContainerReceipt,
    response: Ok,
  }),
  returnReturnables: endpoint({
    method: 'POST',
    path: '/purchasing/returnables/returned',
    summary: 'Containers given back to the supplier',
    access: 'purchasing.receive',
    scope: 'branch',
    body: ContainerReturn,
    response: Ok,
  }),
  countReturnables: endpoint({
    method: 'POST',
    path: '/purchasing/returnables/count',
    summary: 'Count the containers here. What is missing is written off',
    access: 'purchasing.receive',
    scope: 'branch',
    body: ContainerCount,
    response: Ok,
  }),
  settleReturnables: endpoint({
    method: 'POST',
    path: '/purchasing/returnables/settled',
    summary: 'A supplier gave a deposit back, off a bill or in money',
    access: 'purchasing.bills',
    scope: 'branch',
    body: ContainerSettlement,
    response: Ok,
  }),

  bills: endpoint({
    method: 'GET',
    path: '/purchasing/bills',
    summary: 'Supplier bills of this branch',
    access: view,
    scope: 'branch',
    response: z.array(SupplierBill),
  }),
  bill: endpoint({
    method: 'GET',
    path: '/purchasing/bills/:id',
    summary: 'One supplier bill',
    access: view,
    scope: 'branch',
    params: IdParams,
    response: BillDetail,
  }),
  draftFromEInvoice: endpoint({
    only: 'cloud',
    method: 'POST',
    path: '/purchasing/einvoice-drafts/:id',
    summary: 'Start checking a received e-invoice as a supplier bill',
    access: 'purchasing.bills',
    scope: 'branch',
    params: IdParams,
    /** billId: this bill was typed in before, so the e-invoice was joined to it and there is nothing to check. */
    response: z.object({ id: Id.nullable(), billId: Id.nullable() }),
  }),
  postBill: endpoint({
    method: 'POST',
    path: '/purchasing/bills',
    summary: 'Enter a supplier bill',
    access: 'purchasing.bills',
    scope: 'branch',
    // A price above the order can need a manager's PIN.
    approval: true,
    body: BillInput,
    response: z.object({ id: Id }),
  }),
  creditBill: endpoint({
    method: 'POST',
    path: '/purchasing/bills/:id/credits',
    summary: 'Record a credit from the supplier',
    access: 'purchasing.bills',
    scope: 'branch',
    params: IdParams,
    body: CreditInput,
    response: z.object({ id: Id }),
  }),
}
