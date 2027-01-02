import { GUIDE_CURRENCIES } from '@mubinflow/core'
import { z } from 'zod'
import { MenuStyle, ShownDishFacts, ShownFees, ShownSectionStyle } from '../catalog/manage.ts'
import { ConsumerNotice } from '../shared/consumer.ts'
import { endpoint } from '../shared/endpoint.ts'
import { GuestBrand, Id, IdParams, IsoDate, IsoDateTime, Language, Ok } from '../shared/fields.ts'
import { Allergen, Diet, ItemType } from '../shared/food.ts'
import { InvoiceTotals, ReceiptDocument } from '../tax/index.ts'

/**
 * Ordering by guests: from the code on their table, the restaurant's own online shop and a kiosk. Everything here is
 * answered to strangers, so each shape holds only what a guest may see.
 */

export const GuestPlace = z.enum(['table', 'shop', 'kiosk'])
export type GuestPlace = z.infer<typeof GuestPlace>

/**
 * What guests may do at the tables of an area. pay_only: they see and pay their bill by code, but order with the
 * waiter.
 */
export const GuestMode = z.enum(['look', 'order', 'pay', 'pay_only'])
export type GuestMode = z.infer<typeof GuestMode>

/** The extra check before a phone may order: none, staff open the table first, or today's code. */
export const Rated = Ok.extend({ reviewUrl: z.string().nullable() })

export const GuestTableCheck = z.enum(['none', 'first_order', 'staff_opens', 'daily_code'])
export type GuestTableCheck = z.infer<typeof GuestTableCheck>

export const GuideCurrencyCode = z.enum(GUIDE_CURRENCIES)

/** Prices shown beside the dirhams for tourists, as a guide. The owner types the rates and says where from. */
export const GuidePrices = z.object({
  on: z.boolean(),
  /** Where the typed rates come from, such as a bank's published list, and the day they are of. */
  source: z.string().trim().max(120).nullable(),
  asOf: IsoDate.nullable(),
  /** rateMicros: what one unit is worth in dirhams, in millionths. */
  rates: z
    .array(z.object({ code: GuideCurrencyCode, rateMicros: z.int().min(1_000).max(100_000_000) }))
    .max(GUIDE_CURRENCIES.length)
    .refine((list) => new Set(list.map((c) => c.code)).size === list.length, 'Each currency once'),
})
export type GuidePrices = z.infer<typeof GuidePrices>

export const GuestSettings = z.object({
  guidePrices: GuidePrices.default({ on: false, source: null, asOf: null, rates: [] }),
  tableCheck: GuestTableCheck.default('none'),
  defaultMode: GuestMode.default('order'),
  /** Areas that differ from the default. */
  areaModes: z.record(Id, GuestMode).default({}),
  callWaiter: z.boolean().default(true),
  /** A guest who is not happy can tell the manager, quietly. */
  callManager: z.boolean().default(true),
  /** A kiosk order is made once it is paid at the counter. */
  kioskPayFirst: z.boolean().default(false),
  /** The venue's page on a public review site, offered after the guest has answered us. */
  reviewUrl: z
    .url({ protocol: /^https$/ })
    .max(500)
    .nullable()
    .default(null),
  /**
   * Who is shown it. Review sites, Google among them, forbid asking only those who were pleased, so everybody is
   * the usual choice.
   */
  reviewFor: z.enum(['everyone', 'happy']).default('everyone'),
  /**
   * The venue's own computer on its Wi-Fi, such as http://192.168.1.10. Cards then carry a second code for a guest
   * who has the Wi-Fi and no internet. Plain http is usual inside a venue.
   */
  venueUrl: z
    .url({ protocol: /^https?$/ })
    .max(200)
    .nullable()
    .default(null),
})
export type GuestSettings = z.infer<typeof GuestSettings>

const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const GeoPoint = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
export type GeoPoint = z.infer<typeof GeoPoint>

export const ShopZone = z.object({
  /** A circle around the branch, or an outline drawn around it. Neither: the area is its name. */
  radiusKm: z.number().min(0.2).max(100).nullable().default(null),
  outline: z.array(GeoPoint).min(3).max(60).nullable().default(null),
  name: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().max(60).nullable().default(null),
  feeFils: z.int().min(0).max(100_000),
  minOrderFils: z.int().min(0).max(1_000_000).default(0),
  /** An area further away takes longer than the shop's usual time. */
  extraMinutes: z.int().min(0).max(240).default(0),
})
export type ShopZone = z.infer<typeof ShopZone>

export const ShopSettings = z.object({
  enabled: z.boolean().default(false),
  /** A group can order together over one link, for one pick-up. */
  rounds: z.boolean().default(false),
  pickup: z.boolean().default(true),
  delivery: z.boolean().default(false),
  zones: z.array(ShopZone).max(40).default([]),
  /** Where the branch is: the centre of the circles and of the drawing. */
  location: GeoPoint.nullable().default(null),
  /** How long an order takes: the earliest "later" time. */
  leadMinutes: z.int().min(5).max(600).default(30),
  /** Both empty: open all day. May run past midnight. */
  openFrom: ClockTime.nullable().default(null),
  openTo: ClockTime.nullable().default(null),
  /** Staff accept each online order before the kitchen gets it. */
  acceptFirst: z.boolean().default(false),
  /**
   * Online orders an hour from numbers nobody vouches for. Past it, new ones wait for staff. A proven number, a guest
   * served before, a paid order and one that staff accepted do not count.
   */
  unprovenPerHour: z.int().min(1).max(500).default(20),
  /** Guests may pay online after ordering, besides paying on collection or delivery. */
  onlinePayment: z.boolean().default(false),
  /** Paid online before the kitchen starts, for each way of getting the food. */
  payFirstPickup: z.boolean().default(false),
  payFirstDelivery: z.boolean().default(false),
  /** While the kitchen is busy: how much longer an order takes, and how many are taken for a quarter of an hour. */
  busyExtraMinutes: z.int().min(0).max(240).default(20),
  busyPerQuarter: z.int().min(1).max(100).default(4),
  /** The largest order taken without a phone call. */
  maxOrderFils: z.int().min(1_000).max(100_000_000).default(150_000),
  /** A picture across the top of the shop. Uploaded as a public file, like a menu picture. */
  coverFileId: Id.nullable().default(null),
})
export type ShopSettings = z.infer<typeof ShopSettings>

export const ShopState = ShopSettings.extend({ paused: z.boolean(), busy: z.boolean(), url: z.string() })
export type ShopState = z.infer<typeof ShopState>

/** What a guest's page is for, answered when the code is scanned or the shop is opened. */
export const GuestVisit = z.object({
  place: GuestPlace,
  branchId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  tableName: z.string().nullable(),
  brand: GuestBrand,
})
export type GuestVisit = z.infer<typeof GuestVisit>

/** What makes the shop page an app a guest can install. */
export const GuestAppInfo = z.object({
  /** The branch's other guest pages, which open inside the same app. */
  bookingPath: z.string().nullable(),
  joinPath: z.string().nullable(),
  /** Offers as notifications, where the venue does telemarketing. The words the guest agrees to come with it. */
  offers: z
    .object({ publicKey: z.string(), wording: z.object({ en: z.string(), ar: z.string() }) })
    .nullable(),
})
export type GuestAppInfo = z.infer<typeof GuestAppInfo>

export const FeeRefundState = z.enum(['open', 'refunded', 'declined'])
export const FeeRefundInput = z
  .object({
    orderRef: z.string().trim().min(1).max(60),
    guestName: z.string().trim().min(1).max(100),
    contact: z.string().trim().max(100).nullable().default(null),
    /** The fee the guest says they were not shown. */
    what: z.string().trim().min(1).max(200),
    amountFils: z.int().min(1).max(100_000_000),
    askedOn: IsoDate,
    state: FeeRefundState.default('open'),
    settledOn: IsoDate.nullable().default(null),
    /** How it was paid back, or why not. */
    outcome: z.string().trim().max(300).nullable().default(null),
  })
  .refine((c) => c.state === 'open' || !!c.settledOn, { path: ['settledOn'], message: 'required' })
  .refine((c) => c.state === 'open' || !!c.outcome, { path: ['outcome'], message: 'required' })
export type FeeRefundInput = z.input<typeof FeeRefundInput>
export const FeeRefund = z.object({
  id: Id,
  orderRef: z.string(),
  guestName: z.string(),
  contact: z.string().nullable(),
  what: z.string(),
  amountFils: z.int(),
  askedOn: IsoDate,
  /** The last day to pay it back. */
  dueOn: IsoDate,
  state: FeeRefundState,
  settledOn: IsoDate.nullable(),
  outcome: z.string().nullable(),
  overdue: z.boolean(),
})
export type FeeRefund = z.infer<typeof FeeRefund>

export const GuestShopInfo = z.object({
  app: GuestAppInfo,
  name: z.string(),
  nameAr: z.string().nullable(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  address: z.string().nullable(),
  addressAr: z.string().nullable(),
  phone: z.string().nullable(),
  /** Why no order can be placed now. Null when one can. */
  closed: z.enum(['off', 'paused', 'hours']).nullable(),
  pickup: z.boolean(),
  delivery: z.boolean(),
  zones: z.array(ShopZone),
  location: GeoPoint.nullable(),
  /** Longer while the kitchen is busy. */
  leadMinutes: z.int(),
  busy: z.boolean(),
  openFrom: z.string().nullable(),
  openTo: z.string().nullable(),
  payFirst: z.object({ pickup: z.boolean(), delivery: z.boolean() }),
  brand: GuestBrand,
  coverFileId: Id.nullable(),
  /** Who is selling, as the law has an online shop say it. */
  legalName: z.string(),
  tradeLicenceNo: z.string().nullable(),
  email: z.string().nullable(),
  notice: ConsumerNotice,
})
export type GuestShopInfo = z.infer<typeof GuestShopInfo>

const PlainGuestOption = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  priceFils: z.int(),
  isDefault: z.boolean(),
  maxQty: z.int(),
  soldOut: z.boolean(),
  addsAllergens: z.array(Allergen),
  removesAllergens: z.array(Allergen),
  /** What taking it adds to the dish's calories. */
  calories: z.int().nullable().default(null),
})

const guestGroup = <T extends z.ZodType>(option: T) =>
  z.object({
    id: Id,
    kind: z.enum(['size', 'choice', 'extra', 'remove']),
    name: z.string(),
    nameAr: z.string().nullable(),
    min: z.int(),
    max: z.int(),
    onMenu: z.boolean().optional(),
    spice: z.boolean().default(false),
    options: z.array(option),
  })

export const GuestOption = PlainGuestOption.extend({ followUp: guestGroup(PlainGuestOption).optional() })
export type GuestOption = z.infer<typeof GuestOption>

export const GuestGroup = guestGroup(GuestOption)
export type GuestGroup = z.infer<typeof GuestGroup>

export const GuestItem = z.object({
  ...ShownDishFacts.shape,
  notYet: z.boolean().optional(),
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  description: z.string().nullable(),
  descriptionAr: z.string().nullable(),
  type: ItemType,
  priceFils: z.int(),
  priceUnit: z.enum(['kg', '100g']).optional(),
  minQty: z.int().optional(),
  perPerson: z.boolean().optional(),
  marketPrice: z.boolean().optional(),
  priced: z.boolean().optional(),
  soldBy: z.enum(['portion', 'weight', 'open']).optional(),
  usualPriceFils: z.int().nullable(),
  /** No VAT is charged on it, so that the basket can name the sum the bill will ask. */
  noVat: z.boolean(),
  imageFileId: Id.nullable(),
  /** Shown with the picture when its licence asks for it. */
  pictureCredit: z.string().nullable(),
  /** The picture was made by a computer and is not a photo of the dish. Guests are told. */
  pictureMade: z.boolean().optional(),
  /** How much comes, where the venue says. */
  portionGrams: z.int().optional(),
  pieces: z.int().optional(),
  sizePhotoFileId: Id.optional(),
  allergens: z.array(Allergen),
  /**
   * Everything that can be in the dish has been checked: the dish, and each choice that adds food to it. Only then
   * may it be called free of an allergen.
   */
  allergensKnown: z.boolean().default(false),
  /** Of those, the ones that are there only because the kitchen is using something else today. */
  substituteAllergens: z.array(Allergen),
  diets: z.array(Diet),
  containsAlcohol: z.boolean(),
  containsPork: z.boolean(),
  forChildren: z.boolean().optional(),
  minAge: z.int().nullable(),
  calories: z.int().nullable(),
  healthyApproved: z.boolean().optional(),
  nutriMark: z.enum(['a', 'b', 'c', 'd', 'e']).optional(),
  soldOut: z.boolean(),
  /** Why it cannot be ordered here although it is on the menu. */
  askStaff: z.enum(['by_weight', 'not_now', 'market']).nullable(),
  /** Staff check an ID before it is made. */
  needsId: z.boolean(),
  groups: z.array(GuestGroup),
  comboSteps: z.array(
    z.object({
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      min: z.int(),
      max: z.int(),
      choices: z.array(z.object({ itemId: Id, surchargeFils: z.int() })),
    }),
  ),
})
export type GuestItem = z.infer<typeof GuestItem>

export const GuestMenu = z.object({
  style: MenuStyle.optional(),
  fees: ShownFees.optional(),
  today: z.string().optional(),
  /** Approved names and descriptions in further languages, by language and then by the id of what they name. */
  translations: z
    .record(
      z.string(),
      z.record(z.string(), z.object({ name: z.string(), description: z.string().nullable() })),
    )
    .optional(),
  sections: z.array(
    z.object({
      ...ShownSectionStyle.shape,
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      itemIds: z.array(Id),
    }),
  ),
  /** Every item above, and the items that only appear inside set menus. */
  items: z.array(GuestItem),
  /** Currencies a price may also be shown in, each with where its rate is from. */
  guide: z
    .array(z.object({ code: GuideCurrencyCode, rateMicros: z.int(), source: z.string(), asOf: IsoDate }))
    .optional(),
  /** The daily energy figures to quote when dishes show calories. */
  dailyKcal: z.object({ adult: z.int(), child: z.int() }).nullish(),
})
export type GuestMenu = z.infer<typeof GuestMenu>

export const GuestLineStatus = z.enum([
  /** Not sent: the order goes to the kitchen once it is paid. */
  'unpaid',
  'waiting',
  'received',
  'making',
  'ready',
  'served',
  'refused',
  'cancelled',
])
export type GuestLineStatus = z.infer<typeof GuestLineStatus>

export const GuestLine = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  /** Thousandths of a portion, or grams x 1000. */
  qty: z.int(),
  soldBy: z.enum(['portion', 'weight', 'open']),
  options: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int() })),
  note: z.string().nullable(),
  /** The name another guest gave. Never a member of staff. */
  by: z.string().nullable(),
  mine: z.boolean(),
  status: GuestLineStatus,
  amountFils: z.int(),
})
export type GuestLine = z.infer<typeof GuestLine>

export const GuestOrder = z.object({
  orderNumber: z.int(),
  lines: z.array(GuestLine),
  totals: InvoiceTotals,
  paidFils: z.int(),
  openFils: z.int(),
  billAsked: z.boolean(),
  /** The wanted time of a later pick-up or delivery. */
  dueAt: IsoDateTime.nullable(),
  /** Where the driver stands with it. Null: not left, or not a delivery of ours. */
  delivery: z.enum(['out', 'delivered', 'failed']).nullable(),
})
export type GuestOrder = z.infer<typeof GuestOrder>

/** The charges added to the menu prices, shown before ordering and paying. */
export const GuestCharges = z.object({
  serviceChargeBp: z.int(),
  municipalityFeeBp: z.int(),
  vatBp: z.int(),
  /** all_inclusive and vat_inclusive prices already hold the VAT; exclusive ones do not. */
  priceBasis: z.enum(['all_inclusive', 'vat_inclusive', 'exclusive']),
  feeOnServiceCharge: z.boolean(),
  vatOnFee: z.boolean(),
})
export type GuestCharges = z.infer<typeof GuestCharges>

const GuestPick = z.object({ optionId: Id, qty: z.int() })

/** What a known guest usually has, ready to be put in the basket again. Allergies are checked when it is sent. */
export const GuestUsual = z.object({
  kind: z.enum(['usual', 'last']),
  lines: z.array(
    z.object({
      menuItemId: Id,
      qty: z.int(),
      options: z.array(GuestPick),
      choices: z.array(z.object({ stepId: Id, menuItemId: Id, options: z.array(GuestPick) })),
    }),
  ),
})
export type GuestUsual = z.infer<typeof GuestUsual>

export const GuestState = z.object({
  /** Per guest, told before anything is ordered. */
  minimumChargeFils: z.int().nullable(),
  /** over: the bill was paid or the time ran out. The code has to be scanned again to order. */
  visit: z.enum(['open', 'over']),
  mode: GuestMode,
  /** What still has to happen before this phone can order. */
  blocked: z.enum(['staff_opens', 'daily_code', 'branch_paused', 'paused']).nullable(),
  callWaiter: z.boolean(),
  callManager: z.boolean(),
  canPayOnline: z.boolean(),
  name: z.string().nullable(),
  /** Set once the phone number was confirmed by code. */
  known: z
    .object({
      name: z.string(),
      allergies: z.array(Allergen),
      avoids: z.array(z.string()),
      usual: GuestUsual.nullable(),
      /** Other dishes they have had more than once. */
      liked: z.array(Id),
      /** Their loyalty card, where the venue runs points or stamps. */
      card: z
        .object({
          points: z.int(),
          pointsValueFils: z.int(),
          stamps: z.array(
            z.object({ name: z.string(), nameAr: z.string().nullable(), have: z.int(), need: z.int() }),
          ),
        })
        .nullable(),
    })
    .nullable(),
  canKnow: z.boolean(),
  charges: GuestCharges,
  order: GuestOrder.nullable(),
  /** The order waits for payment until this moment, and the kitchen has not seen it. */
  payBy: IsoDateTime.nullable(),
  /** At a kiosk: nothing is made until it is paid at the counter. */
  counterFirst: z.boolean(),
  /** The order was not paid in time and was not made. */
  notPaid: z.boolean(),
  /** The visit is paid for and has not been rated: ask how it was. */
  canRate: z.boolean(),
  /** Basket lines of this phone that have reached the venue. */
  taken: z.array(z.object({ key: Id, qty: z.int() })),
  /** Invoices paid from this phone or at this table during this visit. */
  receipts: z.array(
    z.object({ number: z.string(), token: z.string(), totalFils: z.int(), refundedFils: z.int() }),
  ),
})
export type GuestState = z.infer<typeof GuestState>

const ShortText = (max: number) => z.string().trim().max(max)

export const GuestLineInput = z.object({
  /** The line of the basket on the phone. Sending it again is then known and taken once. */
  key: Id.optional(),
  menuItemId: Id,
  /** Whole portions only, so thousandths. */
  qty: z.int().min(1_000).max(20_000).multipleOf(1_000),
  options: z
    .array(z.object({ optionId: Id, qty: z.int().min(1).max(20).default(1) }))
    .max(30)
    .default([]),
  choices: z
    .array(
      z.object({
        stepId: Id,
        menuItemId: Id,
        options: z
          .array(z.object({ optionId: Id, qty: z.int().min(1).max(20).default(1) }))
          .max(30)
          .default([]),
      }),
    )
    .max(20)
    .optional(),
  note: ShortText(120).optional(),
  /** The guest read the allergy warning and wants it anyway. */
  confirmAllergy: z.boolean().default(false),
})
export type GuestLineInput = z.input<typeof GuestLineInput>

export const GuestFulfilment = z.object({
  kind: z.enum(['pickup', 'delivery']),
  /** Empty means as soon as possible. */
  at: IsoDateTime.nullable().default(null),
  name: z.string().trim().min(2).max(60),
  phone: z.string().trim().min(6).max(30),
  zone: ShortText(60).nullable().default(null),
  address: ShortText(300).nullable().default(null),
  /** Where the guest's phone says they are. Used to check the area and not kept. */
  location: GeoPoint.nullable().default(null),
})
export type GuestFulfilment = z.input<typeof GuestFulfilment>

export const GuestOrderSend = z
  .object({
    lines: z.array(GuestLineInput).min(1).max(30),
    /** What the person ordering is allergic to. It goes to the kitchen like a waiter's entry. */
    allergies: z.array(Allergen).max(14).optional(),
    /** They agreed that we use this. Health data is not taken without it. */
    allergyConsent: z.literal(true).optional(),
    note: ShortText(300).optional(),
    /** What the others at the table see next to these dishes, and what staff call out. */
    name: ShortText(30).optional(),
    /** Online shop only. */
    fulfilment: GuestFulfilment.optional(),
    /** The code from a slip that came with an earlier order. Online shop only. */
    offerCode: z.string().trim().max(20).optional(),
    /** The total the guest saw. Refused when prices changed in between. */
    expectedFils: z.int().min(0).optional(),
  })
  .refine((o) => !o.allergies?.length || o.allergyConsent === true, {
    message: 'consent_needed',
    path: ['allergyConsent'],
  })
export type GuestOrderSend = z.input<typeof GuestOrderSend>

/** Said after ordering. It reaches the order, the kitchen and the waiters at once. */
export const GuestAllergiesSend = z.object({
  allergies: z.array(Allergen).min(1).max(14),
  /** They agreed that we use this. */
  allergyConsent: z.literal(true),
})

export const GuestAllergiesTold = z.object({
  /** Whether there was an order for it to reach. Without one it goes with the next one. */
  told: z.boolean(),
  /** Dishes already with them that hold it. */
  served: z.array(z.object({ name: z.string(), nameAr: z.string().nullable() })),
})
export type GuestAllergiesTold = z.infer<typeof GuestAllergiesTold>

export const TableCards = z.object({
  /** Paying by phone is chosen for some table while online payment is not switched on. */
  payOff: z.boolean(),
  cards: z.array(
    z.object({
      tableId: Id,
      name: z.string(),
      /** What a phone at this table can do now. */
      order: z.boolean(),
      pay: z.boolean(),
      /** The card last printed for it says something else. */
      outdated: z.boolean(),
    }),
  ),
})
export type TableCards = z.infer<typeof TableCards>

export const GuestSent = z.object({
  orderNumber: z.int(),
  waiting: z.boolean(),
  payBy: IsoDateTime.nullable(),
})

export const GuestPayRequest = z.discriminatedUnion('what', [
  z.object({ what: z.literal('all') }),
  z.object({ what: z.literal('items'), lineIds: z.array(Id).min(1).max(100) }),
  z.object({ what: z.literal('share'), ways: z.int().min(2).max(30) }),
  z.object({ what: z.literal('amount'), amountFils: z.int().min(100).max(100_000_000) }),
])
export type GuestPayRequest = z.infer<typeof GuestPayRequest>

export const GuestKnown = z.object({
  name: z.string(),
  allergies: z.array(Allergen),
  avoids: z.array(z.string()),
})

export const GuestCall = z.object({
  id: Id,
  kind: z.enum(['waiter', 'bill', 'bill_cash', 'bill_card', 'manager']),
  tableName: z.string(),
  orderId: Id.nullable(),
  at: IsoDateTime,
})
export type GuestCall = z.infer<typeof GuestCall>

/** A tax invoice as its private link shows it. */
export const GuestReceipt = ReceiptDocument.extend({
  brand: GuestBrand,
  /** Whether it can be sent to a phone: the venue has WhatsApp or text messages connected. */
  canSend: z.boolean(),
  /** Whether the company can email it. */
  canEmail: z.boolean(),
  canRate: z.boolean(),
  /** Credit notes issued on this invoice since. */
  refunds: z.array(z.object({ number: z.string(), issuedAt: IsoDateTime, totalFils: z.int() })),
})
export type GuestReceipt = z.infer<typeof GuestReceipt>

/** A short question after the visit: stars, and a word if they like. */
export const GuestRating = z.object({
  rating: z.int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
})
export type GuestRating = z.input<typeof GuestRating>

const guest = { access: 'guest', scope: 'branch' } as const
const setup = { access: 'ordering.setup', scope: 'branch' } as const
const staff = { access: 'ordering.take_orders', scope: 'branch' } as const
const CodeParams = z.object({ branchId: Id })

/** What a kiosk shows after an order: the code that pays it, and its own card machine where it has one. */
export const KioskBill = z.object({
  /** card: its machine is working. declined: it said no. ask_staff: its answer was lost. */
  state: z.enum(['open', 'card', 'declined', 'ask_staff', 'paid']),
  openFils: z.int(),
  /** The address in the code a guest scans to pay. Null: no payment company. */
  url: z.string().nullable(),
  /** A card machine stands at this kiosk. */
  machine: z.boolean(),
})
export type KioskBill = z.infer<typeof KioskBill>

export const guestOrderingApi = {
  scan: endpoint({
    method: 'POST',
    path: '/guest/scan',
    summary: 'Open the page behind the code on a table',
    access: 'public',
    limit: { max: 120, minutes: 10 },
    secret: true,
    body: z.object({ code: z.string().min(1).max(100) }),
    response: GuestVisit,
  }),
  shopInfo: endpoint({
    method: 'GET',
    path: '/guest/shop/:branchId',
    summary: 'The online shop of a branch',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    params: CodeParams,
    /** brand: the page of one brand of a kitchen that runs several. */
    query: z.object({ brand: Id.optional() }),
    response: GuestShopInfo,
  }),
  shopStart: endpoint({
    method: 'POST',
    path: '/guest/shop/:branchId/start',
    summary: 'Start ordering in the online shop',
    access: 'public',
    limit: { max: 60, minutes: 10 },
    secret: true,
    params: CodeParams,
    /** key: from a link sent to the guest's phone, so that the shop knows them. */
    query: z.object({ key: z.string().max(100).optional() }),
    response: GuestVisit,
  }),
  kioskStart: endpoint({
    method: 'POST',
    path: '/guest/kiosk',
    summary: 'Start the next guest on a kiosk tablet',
    access: 'device',
    scope: 'branch',
    limit: { max: 600, minutes: 10 },
    secret: true,
    response: GuestVisit,
  }),
  kioskBill: endpoint({
    method: 'GET',
    path: '/guest/kiosk/bill',
    summary: 'How the order just made on the kiosk can be paid',
    access: 'guest',
    scope: 'branch',
    limit: { max: 600, minutes: 10 },
    response: KioskBill,
  }),
  kioskCard: endpoint({
    method: 'POST',
    path: '/guest/kiosk/card',
    summary: 'Send the amount to the card machine of this kiosk',
    access: 'guest',
    scope: 'branch',
    limit: { max: 60, minutes: 10 },
    secret: true,
    response: Ok,
  }),
  menu: endpoint({
    method: 'GET',
    path: '/guest/menu',
    summary: 'The menu as a guest may order it now',
    ...guest,
    query: z.object({ brand: Id.optional() }),
    limit: { max: 120, minutes: 10 },
    response: GuestMenu,
  }),
  state: endpoint({
    method: 'GET',
    path: '/guest/state',
    summary: 'The visit, what was ordered and where it is',
    ...guest,
    limit: { max: 900, minutes: 10 },
    response: GuestState,
  }),
  send: endpoint({
    method: 'POST',
    path: '/guest/orders',
    summary: 'Send an order',
    ...guest,
    limit: { max: 20, minutes: 10 },
    body: GuestOrderSend,
    response: GuestSent,
  }),
  allergies: endpoint({
    method: 'POST',
    path: '/guest/allergies',
    summary: 'Say an allergy after ordering',
    ...guest,
    limit: { max: 30, minutes: 10 },
    body: GuestAllergiesSend,
    response: GuestAllergiesTold,
  }),
  checkOffer: endpoint({
    method: 'POST',
    path: '/guest/offer',
    summary: 'What a code from a slip, or a coupon, is worth',
    ...guest,
    limit: { max: 10, minutes: 10 },
    body: z.object({ code: z.string().trim().min(4).max(20) }),
    response: z.object({
      percentBp: z.int(),
      minOrderFils: z.int(),
      /** A coupon may take an amount off instead of a share. */
      amountFils: z.int().nullable().optional(),
    }),
  }),
  tableCode: endpoint({
    method: 'POST',
    path: '/guest/table-code',
    summary: "Enter today's code to order from this table",
    ...guest,
    limit: { max: 10, minutes: 10 },
    body: z.object({ code: z.string().trim().min(1).max(8) }),
    /** ok false: wrong code. Not an error, so that the try is counted. */
    response: z.object({ ok: z.boolean() }),
  }),
  call: endpoint({
    method: 'POST',
    path: '/guest/call',
    summary: 'Call a waiter, ask for the bill or tell the manager',
    ...guest,
    limit: { max: 12, minutes: 10 },
    body: z.object({ kind: z.enum(['waiter', 'bill', 'bill_cash', 'bill_card', 'manager']) }),
    response: Ok,
  }),
  pay: endpoint({
    method: 'POST',
    path: '/guest/pay',
    summary: 'Pay all or part of the bill online',
    ...guest,
    limit: { max: 20, minutes: 10 },
    secret: true,
    body: z.object({
      pay: GuestPayRequest,
      tipFils: z.int().min(0).max(100_000).default(0),
      language: Language,
    }),
    response: z.object({ paymentId: Id, payUrl: z.string() }),
  }),
  payment: endpoint({
    method: 'GET',
    path: '/guest/payments/:id',
    summary: 'Whether a payment arrived',
    ...guest,
    limit: { max: 600, minutes: 10 },
    params: IdParams,
    response: z.object({
      state: z.enum(['waiting', 'paid', 'failed', 'in_doubt']),
      /** The bill had no room for the money: it is on its way back. */
      returned: z.boolean().optional(),
      amountFils: z.int(),
      tipFils: z.int(),
      receiptToken: z.string().nullable(),
    }),
  }),
  receipt: endpoint({
    method: 'GET',
    path: '/guest/receipt/:token',
    summary: 'A receipt by its private link',
    access: 'public',
    limit: { max: 120, minutes: 10 },
    params: z.object({ token: z.string().min(20).max(200) }),
    response: GuestReceipt,
  }),
  sendReceipt: endpoint({
    method: 'POST',
    path: '/guest/receipt/:token/send',
    summary: 'Send a receipt to a mobile by WhatsApp or text message',
    access: 'public',
    limit: { max: 30, minutes: 10 },
    secret: true,
    params: z.object({ token: z.string().min(20).max(200) }),
    body: z.object({ phone: z.string().trim().min(6).max(30), language: Language }),
    response: Ok,
  }),
  emailReceipt: endpoint({
    method: 'POST',
    path: '/guest/receipt/:token/email',
    summary: 'Send a receipt by email',
    access: 'public',
    limit: { max: 30, minutes: 10 },
    secret: true,
    params: z.object({ token: z.string().min(20).max(200) }),
    body: z.object({ email: z.email().max(200), language: Language }),
    response: Ok,
  }),
  appOffers: endpoint({
    method: 'POST',
    path: '/guest/app/offers',
    summary: 'Ask to be shown offers by the installed app on this phone',
    ...guest,
    limit: { max: 10, minutes: 10 },
    body: z.object({
      subscription: z.object({
        endpoint: z.url({ protocol: /^https$/ }).max(1000),
        keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
      }),
      language: Language,
    }),
    response: Ok,
  }),
  stopAppOffers: endpoint({
    method: 'POST',
    path: '/guest/app/offers/stop',
    summary: 'Stop offers on this phone',
    ...guest,
    limit: { max: 20, minutes: 10 },
    body: z.object({ endpoint: z.string().min(1).max(1000), language: Language }),
    response: Ok,
  }),
  rate: endpoint({
    method: 'POST',
    path: '/guest/rating',
    summary: 'Say how the visit was',
    ...guest,
    limit: { max: 10, minutes: 10 },
    body: GuestRating,
    response: Rated,
  }),
  rateReceipt: endpoint({
    method: 'POST',
    path: '/guest/receipt/:token/rating',
    summary: 'Say how the visit was, from the receipt',
    access: 'public',
    limit: { max: 30, minutes: 10 },
    params: z.object({ token: z.string().min(20).max(200) }),
    body: GuestRating,
    response: Rated,
  }),
  phoneCode: endpoint({
    method: 'POST',
    path: '/guest/phone-code',
    summary: 'Send a code to a phone number',
    ...guest,
    limit: { max: 6, minutes: 10 },
    secret: true,
    body: z.object({ phone: z.string().trim().min(6).max(30), language: Language }),
    response: z.object({
      ok: z.literal(true),
      /** Only on a test server, where no message is really sent. */
      testCode: z.string().optional(),
    }),
  }),
  phoneVerify: endpoint({
    method: 'POST',
    path: '/guest/phone-code/verify',
    summary: 'Confirm the phone number and bring in wishes and allergies',
    ...guest,
    limit: { max: 12, minutes: 10 },
    body: z.object({
      code: z
        .string()
        .trim()
        .regex(/^\d{6}$/),
      name: z.string().trim().min(2).max(60),
      language: Language,
    }),
    /** known is null when the code was wrong or too old. Not an error, so that the try is counted. */
    response: z.object({ known: GuestKnown.nullable() }),
  }),

  // Staff.
  tableCards: endpoint({
    method: 'GET',
    path: '/ordering/table-cards',
    summary: 'What each table card may say, and which printed ones are no longer true',
    access: 'session',
    scope: 'branch',
    response: TableCards,
  }),
  tableCardsPrinted: endpoint({
    method: 'POST',
    path: '/ordering/table-cards/printed',
    summary: 'Note what the cards just printed say',
    access: 'floor.manage',
    scope: 'branch',
    body: z.object({ tableIds: z.array(Id).min(1).max(1000) }),
    response: Ok,
  }),
  getSettings: endpoint({
    method: 'GET',
    path: '/ordering/guest-settings',
    summary: 'How guests order at this branch',
    ...setup,
    response: GuestSettings.extend({ todayCode: z.string() }),
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/ordering/guest-settings',
    summary: 'Change how guests order at this branch',
    ...setup,
    body: GuestSettings,
    response: Ok,
  }),
  getShop: endpoint({
    method: 'GET',
    path: '/ordering/shop',
    summary: 'The online shop of this branch',
    ...setup,
    response: ShopState,
  }),
  getConsumerNotice: endpoint({
    method: 'GET',
    path: '/ordering/consumer-notice',
    summary: 'The minimum charge, terms and return rules told to guests',
    ...setup,
    response: ConsumerNotice,
  }),
  saveConsumerNotice: endpoint({
    method: 'PUT',
    path: '/ordering/consumer-notice',
    summary: 'Change what guests are told before they buy',
    ...setup,
    body: ConsumerNotice,
    response: Ok,
  }),
  feeRefunds: endpoint({
    method: 'GET',
    path: '/ordering/fee-refunds',
    summary: 'Fees guests ask back because they were not shown',
    ...setup,
    response: z.array(FeeRefund),
  }),
  saveFeeRefund: endpoint({
    method: 'PUT',
    path: '/ordering/fee-refunds/:id',
    summary: 'Log a request to get a fee back, or how it ended',
    ...setup,
    params: IdParams,
    body: FeeRefundInput,
    response: Ok,
  }),
  saveShop: endpoint({
    method: 'PUT',
    path: '/ordering/shop',
    summary: 'Change the online shop',
    ...setup,
    body: ShopSettings,
    response: Ok,
  }),
  pauseGuests: endpoint({
    method: 'PUT',
    path: '/ordering/guest-pause',
    summary: 'Stop or take again orders from table codes or the kiosk',
    ...staff,
    body: z.object({ place: z.enum(['table', 'kiosk']), paused: z.boolean() }),
    response: Ok,
  }),
  pauseShop: endpoint({
    method: 'PUT',
    path: '/ordering/shop/paused',
    summary: 'Stop or start taking online orders',
    ...staff,
    body: z.object({ paused: z.boolean() }),
    response: Ok,
  }),
  slowShop: endpoint({
    method: 'PUT',
    path: '/ordering/shop/busy',
    summary: 'Slow the online shop down, or back to normal',
    ...staff,
    body: z.object({ busy: z.boolean() }),
    response: Ok,
  }),
  desk: endpoint({
    method: 'GET',
    path: '/ordering/guest-desk',
    summary: "Open calls from tables, today's code and whether the shop is taking orders",
    ...staff,
    response: z.object({
      calls: z.array(GuestCall),
      todayCode: z.string().nullable(),
      /** Null where no guest used that way lately: there is nothing to pause. */
      tables: z.enum(['open', 'paused']).nullable(),
      kiosk: z.enum(['open', 'paused']).nullable(),
      shop: z.enum(['off', 'open', 'busy', 'paused']),
    }),
  }),
  answerCall: endpoint({
    method: 'POST',
    path: '/ordering/guest-calls/:id/done',
    summary: 'Somebody went to the table',
    ...staff,
    params: IdParams,
    response: Ok,
  }),
}
