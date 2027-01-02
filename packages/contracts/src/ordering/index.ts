export * from './round.ts'

import { z } from 'zod'
import { ServeKind } from '../compliance/index.ts'
import { OrderGuest } from '../guests/index.ts'
import { endpoint } from '../shared/endpoint.ts'
import {
  Channel,
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  Name,
  Ok,
  OptionalText,
  Page,
  paged,
} from '../shared/fields.ts'
import { Allergen, ItemType, PrepArea } from '../shared/food.ts'
import { CookLanguage } from '../stock/index.ts'
import { Buyer, InvoiceLine, InvoiceTotals, PaymentMethod } from '../tax/index.ts'
import { OfferReport, OfferSettings, OfferSlip } from './offers.ts'

/** Public contract of the ordering module: endpoints, schemas and types. */

export * from './fair.ts'
export * from './guest.ts'
export * from './iftar.ts'
export * from './offers.ts'
export * from './phone.ts'
export * from './returns.ts'
export * from './web-address.ts'

/** 0 goes out as soon as it is sent; 1 starters, 2 mains, 3 desserts can be held and fired. */
export const Course = z.int().min(0).max(3)
export const Seat = z.int().min(1).max(99).nullable()

export const ChosenOptionInput = z.object({
  optionId: Id,
  qty: z.int().min(1).max(50).default(1),
  /** Brought beside the dish, not on it. It is still at the table, so its allergens still count. */
  onSide: z.boolean().optional(),
})

/** What a screen or phone may ask for. Prices are never accepted, except for open-price items. */
export const OrderLineInput = z.object({
  /** The till's own id of a tapped item. Sent again, it adds only what was not taken the first time. */
  key: Id.optional(),
  menuItemId: Id,
  /** Thousandths: 1000 is one portion. Grams x 1000 when sold by weight. */
  qty: z.int().min(1).max(100_000_000),
  options: z.array(ChosenOptionInput).max(40).default([]),
  choices: z
    .array(z.object({ stepId: Id, menuItemId: Id, options: z.array(ChosenOptionInput).max(40).default([]) }))
    .max(40)
    .optional(),
  openPriceFils: z.int().min(0).max(100_000_000).optional(),
  seat: Seat.default(null),
  course: Course.default(0),
  note: OptionalText,
  /** A person checked the allergy warning with the guest. */
  confirmAllergy: z.boolean().default(false),
  /** The allergens that person was shown. A yes does not count for one that was told since. */
  sawAllergens: z.array(Allergen).max(14).optional(),
})
export type OrderLineInput = z.infer<typeof OrderLineInput>
export type OrderLineRequest = z.input<typeof OrderLineInput>

const SendOptions = z.object({
  /** Courses to keep back until somebody fires them. */
  holdCourses: z.array(Course).max(4).default([]),
  rush: z.boolean().default(false),
})

/** The answers to "a price has changed since this was saved". */
const PRICE_ANSWERS = {
  /** What the waiter was told each of these costs now, and said yes to. */
  prices: z
    .array(z.object({ lineId: Id, nowFils: z.int() }))
    .max(300)
    .optional(),
  /** The guest was promised the old price. For those who may change prices. */
  keepPrices: z.boolean().optional(),
}
export type PriceAnswers = {
  prices?: { lineId: string; nowFils: number }[] | undefined
  keepPrices?: boolean | undefined
}

export const AddLinesInput = SendOptions.extend({
  ...PRICE_ANSWERS,
  lines: z.array(OrderLineInput).min(1).max(100),
  /** Send to the kitchen in the same step. */
  send: z.boolean().default(false),
  /** The yes to the allergy question for unsent dishes that were already on the order and go along. */
  confirmAllergy: z.boolean().default(false),
})
export type AddLinesInput = z.input<typeof AddLinesInput>

export const SendInput = SendOptions.extend({
  ...PRICE_ANSWERS,
  /** Only these unsent lines. Empty means all of them. */
  lineIds: z.array(Id).max(300).optional(),
  confirmAllergy: z.boolean().default(false),
})

/** Handed to a car: at the kerb, or through the window of a lane. */
export const Handover = z.enum(['curbside', 'drive_thru'])
export type Handover = z.infer<typeof Handover>

export const OpenOrderInput = z.object({
  channel: Channel,
  tableIds: z.array(Id).max(20).default([]),
  covers: z.int().min(1).max(500).nullish(),
  customerName: OptionalText,
  phone: OptionalText,
  address: OptionalText,
  /** When a pre-order is wanted. The kitchen gets it in time for this. */
  dueAt: IsoDateTime.nullish(),
  note: OptionalText,
  handover: Handover.optional(),
  /** What to look for: plate, colour, make. */
  car: OptionalText,
})

export const OrderChanges = z.object({
  covers: z.int().min(1).max(500).nullable().optional(),
  /** Long enough for the notes of a whole table's phones. */
  note: z.string().trim().max(4000).nullish(),
  /**
   * Allergies told to the waiter for this table, on top of what a guest profile says. They are added to what is
   * there, and only removed by name, so a screen that is behind never wipes what another one saved.
   */
  allergies: z.array(Allergen).max(14).optional(),
  removeAllergies: z.array(Allergen).max(14).optional(),
  /** The note as this screen last saw it. When given and out of date, the note is not written over. */
  noteWas: z.string().nullish(),
  customerName: OptionalText,
  phone: OptionalText,
  address: OptionalText,
  dueAt: IsoDateTime.nullable().optional(),
  car: OptionalText,
  /** The car has arrived. */
  carHere: z.boolean().optional(),
  leaveBy: IsoDateTime.nullable().optional(),
})

export const LineState = z.enum(['draft', 'pending', 'sent', 'removed', 'cancelled'])
export const KitchenState = z.enum(['held', 'new', 'preparing', 'ready', 'served'])
export type KitchenState = z.infer<typeof KitchenState>

export const DiscountKind = z.enum(['percent', 'amount', 'free'])
export const Discount = z.object({
  id: Id,
  lineId: Id.nullable(),
  kind: DiscountKind,
  /** Basis points for percent, fils for amount, unused for free. */
  value: z.int(),
  reason: z.string(),
  givenBy: z.string(),
  approvedBy: z.string().nullable(),
})
export type Discount = z.infer<typeof Discount>

export const LineOption = z.object({
  optionId: Id.nullable(),
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int(),
  priceFils: z.int(),
  onSide: z.boolean().optional(),
})

export const OrderLine = z.object({
  id: Id,
  /** The till's own id of the tap that made this line, so the till can drop what it no longer has to send. */
  key: Id.nullable(),
  menuItemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  type: ItemType,
  soldBy: z.enum(['portion', 'weight', 'open']),
  qty: z.int(),
  unitPriceFils: z.int(),
  options: z.array(LineOption),
  parts: z.array(
    z.object({
      menuItemId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      options: z.array(LineOption),
    }),
  ),
  seat: Seat,
  course: Course,
  note: z.string().nullable(),
  /** Food tags left out because the guest avoids them and no option does it. */
  leaveOut: z.array(z.string()),
  state: LineState,
  /** Where the kitchen is with it. Null before it is sent, or when nothing needs making. */
  kitchen: KitchenState.nullable(),
  grossFils: z.int(),
  discountFils: z.int(),
  amountFils: z.int(),
  allergens: z.array(Allergen),
  /** Allergens of the guest or table that this line contains. */
  allergyConflicts: z.array(Allergen),
  allergyConfirmedBy: z.string().nullable(),
  minAge: z.int().nullable(),
  addedBy: z.string(),
  sentAt: IsoDateTime.nullable(),
  cancel: z
    .object({ at: IsoDateTime, by: z.string(), reason: z.string(), made: z.boolean().nullable() })
    .nullable(),
})
export type OrderLine = z.infer<typeof OrderLine>

export const Check = z.object({
  id: Id,
  number: z.int(),
  status: z.enum(['open', 'paid']),
  /** True for the check that holds everything not split off. */
  rest: z.boolean(),
  /** Opened again after it was closed, to be corrected. */
  reopened: z.boolean(),
  lines: z.array(
    z.object({
      lineId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      qty: z.int(),
      soldBy: z.enum(['portion', 'weight', 'open']),
      grossFils: z.int(),
      discountFils: z.int(),
      amountFils: z.int(),
      options: z.array(LineOption),
    }),
  ),
  totals: InvoiceTotals,
  paidFils: z.int(),
  openFils: z.int(),
  buyer: Buyer.nullable(),
  billPrints: z.int(),
  invoiceId: Id.nullable(),
  invoiceNumber: z.string().nullable(),
  /** Payments on this bill that may or may not have taken money. Somebody has to ask before more is taken. */
  unsure: z.array(z.object({ amountFils: z.int(), at: IsoDateTime })),
  /** Payments being taken on it right now, with the drawer of the till that asked. */
  waiting: z.array(z.object({ amountFils: z.int(), at: IsoDateTime, till: z.string().nullable() })),
})
export type Check = z.infer<typeof Check>

/** Items a device holds for an order and has not sent. Only whose and how many: they stay on that device. */
export const Unsent = z.object({ holder: Id, by: z.string(), items: z.int(), at: IsoDateTime })
export type Unsent = z.infer<typeof Unsent>

export const UnsentInput = z.object({
  /** Made once by each browser, to tell its own note from others'. */
  holder: Id,
  items: z.int().min(0).max(999),
  /** The items themselves, so that a spare till can carry on if this one breaks. */
  lines: z.array(OrderLineInput).max(100).optional(),
})
export type UnsentInput = z.infer<typeof UnsentInput>

/** What a device that broke had typed and not sent. */
export const LostDevice = z.object({ deviceId: Id, orders: z.int(), items: z.int() })
export type LostDevice = z.infer<typeof LostDevice>

/** No order: the sale that was on the counter screen. */
export const TakenBasket = z.object({ orderId: Id.nullable(), lines: z.array(OrderLineInput) })
export type TakenBasket = z.infer<typeof TakenBasket>

export const Order = z.object({
  id: Id,
  number: z.int(),
  businessDay: IsoDate,
  channel: Channel,
  /** Opened by somebody practising: nothing is sold, cooked or booked. */
  practice: z.boolean(),
  status: z.enum(['open', 'closed', 'cancelled']),
  tableIds: z.array(Id),
  tableNames: z.array(z.string()),
  /** The floor area of the first table, where prices can differ by area. */
  areaId: Id.nullable().optional(),
  covers: z.int().nullable(),
  handover: Handover.nullable(),
  car: z.string().nullable(),
  /** When a guest last ordered from their phone, while nobody of the staff has looked. */
  guestNewsAt: IsoDateTime.nullable(),
  /** When the table has to be free again. */
  leaveBy: IsoDateTime.nullable(),
  carHereAt: IsoDateTime.nullable(),
  customerName: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  dueAt: IsoDateTime.nullable(),
  note: z.string().nullable(),
  allergies: z.array(Allergen),
  guest: OrderGuest.nullable(),
  waiterId: Id.nullable(),
  waiterName: z.string().nullable(),
  openedAt: IsoDateTime,
  closedAt: IsoDateTime.nullable(),
  /** Money held for this order and not yet used on its bill. */
  depositFils: z.int(),
  /** Of that, what was taken for this order itself and nobody has said what happens to it. */
  depositUnansweredFils: z.int().default(0),
  billAskedAt: IsoDateTime.nullable(),
  /** A guest's order that goes to the kitchen once it is paid, and is given up after this moment. */
  payBy: IsoDateTime.nullable(),
  /** Something changed after a bill was printed. */
  changedAfterBill: z.boolean(),
  /** The age whoever is here was checked for. Alcohol and shisha wait for it. */
  idCheckedAge: z.int().nullable(),
  lines: z.array(OrderLine),
  discounts: z.array(Discount),
  checks: z.array(Check),
  totals: InvoiceTotals,
  paidFils: z.int(),
  openFils: z.int(),
  /** Baskets not yet sent, on any device. */
  unsent: z.array(Unsent),
  /** As on the floor: some payment on it is in doubt. */
  paymentUnsure: z.boolean(),
})
export type Order = z.infer<typeof Order>

export const TableState = z.enum(['seated', 'ordered', 'food_ready', 'served', 'bill_asked'])

export const OrderSummary = z.object({
  id: Id,
  number: z.int(),
  channel: Channel,
  practice: z.boolean(),
  tableIds: z.array(Id),
  /** Where paid food goes: the tables the order had, once its bill is closed. Empty while it is open. */
  servedTables: z.array(z.string()),
  covers: z.int().nullable(),
  handover: Handover.nullable(),
  car: z.string().nullable(),
  /** When a guest last ordered from their phone, while nobody of the staff has looked. */
  guestNewsAt: IsoDateTime.nullable(),
  /** When the table has to be free again. */
  leaveBy: IsoDateTime.nullable(),
  carHereAt: IsoDateTime.nullable(),
  customerName: z.string().nullable(),
  waiterName: z.string().nullable(),
  state: TableState,
  /** Guest orders that wait for staff to accept them. */
  pending: z.int(),
  /** What the table has waited too long for. */
  waiting: z.enum(['food', 'bill', 'order']).nullable(),
  /** Food is waiting longer than it should. */
  late: z.boolean(),
  overTime: z.boolean(),
  openedAt: IsoDateTime,
  lastVisitAt: IsoDateTime,
  dueAt: IsoDateTime.nullable(),
  totalFils: z.int(),
  /** What the till still has to settle. Null where no bill waits: all paid, or nothing ordered. */
  toPayFils: z.int().nullable(),
  payBy: IsoDateTime.nullable(),
  /** A card or a page may or may not have taken money for it: nobody takes it again before that is settled. */
  paymentUnsure: z.boolean(),
  unsent: z.array(Unsent),
})
export type OrderSummary = z.infer<typeof OrderSummary>

export const SplitInput = z.discriminatedUnion('by', [
  z.object({ by: z.literal('none') }),
  z.object({ by: z.literal('seat') }),
  z.object({ by: z.literal('even'), ways: z.int().min(2).max(50) }),
  /** What each person pays, adding up to what is still open. */
  z.object({ by: z.literal('amount'), amounts: z.array(z.int().min(1)).min(2).max(50) }),
  /** What share of what is still open each person pays, in percent with up to two decimals, together 100. */
  z.object({
    by: z.literal('percent'),
    percents: z.array(z.number().min(0.01).max(99.99).multipleOf(0.01)).min(2).max(20),
  }),
  /** Lines per check. A line listed on several checks is shared between them. The rest stays together. */
  z.object({ by: z.literal('items'), checks: z.array(z.array(Id).min(1).max(300)).min(1).max(50) }),
])
export type SplitInput = z.infer<typeof SplitInput>

/** What a bill that is not an invoice shows. */
export const Bill = z.object({
  checkId: Id,
  practice: z.boolean(),
  orderNumber: z.int(),
  tableNames: z.array(z.string()),
  covers: z.int().nullable(),
  waiterName: z.string().nullable(),
  printedAt: IsoDateTime,
  /** This bill was printed before. */
  copy: z.boolean(),
  /** It takes the place of a printed bill that no longer counts. */
  replaces: z.boolean(),
  seller: z.object({
    name: z.string(),
    legalName: z.string(),
    legalNameAr: z.string().nullable(),
    trn: z.string().nullable(),
    branchName: z.string(),
    branchNameAr: z.string().nullable(),
    address: z.string().nullable(),
    addressAr: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  buyer: Buyer.nullable(),
  lines: z.array(InvoiceLine),
  totals: InvoiceTotals,
  paidFils: z.int(),
  /** The branch's minimum charge per guest, which the bill has to say too. Null: there is none. */
  minimumChargeFils: z.int().nullable().default(null),
  /** What the code on this bill opens for paying it from the guest's phone. Null: no code. */
  payUrl: z.string().nullable().default(null),
})
export type Bill = z.infer<typeof Bill>

/** The code a guest scans to pay one bill with the venue's own payment company. */
export const PayQr = z.object({
  url: z.string().nullable(),
  openFils: z.int(),
  /** When the code stops working. */
  until: IsoDateTime.optional(),
  /** Why there is no code. */
  why: z.enum(['off', 'paid', 'practice']).optional(),
})
export type PayQr = z.infer<typeof PayQr>

export const Station = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  areas: z.array(PrepArea),
  printer: z.string().nullable(),
  backupPrinter: z.string().nullable(),
  /** Every dish with pork is made here, apart from the rest. */
  takesPork: z.boolean().optional(),
})
export type Station = z.infer<typeof Station>
export const StationInput = z.object({
  name: Name,
  nameAr: OptionalText,
  areas: z.array(PrepArea).max(10).default([]),
  printer: OptionalText,
  backupPrinter: OptionalText,
  takesPork: z.boolean().optional(),
  archived: z.boolean().default(false),
})
export type StationInput = z.infer<typeof StationInput>

export const Reason = z.object({
  id: Id,
  kind: z.enum(['cancel', 'discount']),
  name: z.string(),
  nameAr: z.string().nullable(),
})
export type Reason = z.infer<typeof Reason>
export const ReasonInput = z.object({
  kind: z.enum(['cancel', 'discount']),
  name: Name,
  nameAr: OptionalText,
  archived: z.boolean().default(false),
})
export type ReasonInput = z.infer<typeof ReasonInput>

export const OrderingSettings = z.object({
  /** Highest discount with "staff limit" permission, basis points. */
  staffDiscountBp: z.int().min(0).max(10_000),
  managerDiscountBp: z.int().min(0).max(10_000),
  /** Food is late after this many minutes when the dish gives no time of its own. */
  lateAfterMinutes: z.int().min(1).max(240),
  /** Highlight a table after this long. 0 switches it off. */
  tableMinutes: z.int().min(0).max(1_440),
  /** Guest orders from a phone wait until staff accept them. */
  acceptGuestOrders: z.boolean(),
  /** How long before it is due the kitchen gets a pre-order. */
  releaseLeadMinutes: z.int().min(0).max(1_440),
  /** Alert when a table's food has not reached it this long after sending. 0 switches it off. */
  serveWaitMinutes: z.int().min(0).max(240).default(30),
  /** Offer takeaway handed to a car at the kerb, or through a drive-thru window. */
  curbside: z.boolean().default(false),
  driveThru: z.boolean().default(false),
  /** A table that sat this long without ordering is pointed out. 0 switches it off. */
  orderWaitMinutes: z.int().min(0).max(240).default(15),
  /** With this many tickets being made, online orders are promised as on a busy day. 0 switches it off. */
  busyTickets: z.int().min(0).max(500).default(0),
  /** A screen that staff share signs the person out after this long untouched. 0 switches it off. */
  lockAfterMinutes: z.int().min(0).max(240).default(0),
  /** Dishes the venue puts first on the order screen. */
  favouriteItemIds: z.array(Id).max(24).default([]),
  /** Offer first what sells most at this time of day, not over the whole fortnight. */
  popularThisHour: z.boolean().default(false),
  /** Alert when a table asked for the bill this long ago and has not paid. 0 switches it off. */
  billWaitMinutes: z.int().min(0).max(240).default(10),
  /** Dishes marked for children are cooked first, on a ticket of their own. */
  childrenFirst: z.boolean().default(true),
  /** The other food sent with them to the same table reaches the kitchen this much later. 0: no wait. */
  childrenHeadStartMinutes: z.int().min(0).max(20).default(5),
  /** The kitchen screen opens a recipe card for each dish. */
  recipeCards: z.boolean().default(false),
  /** The kitchen screen says when to start each dish of a ticket, so that they are ready together. */
  cookTogether: z.boolean().default(false),
  /** A takeaway or delivery order is ticked item by item before it can be handed over. */
  packCheck: z.boolean().default(false),
  /** What else goes into every bag, such as cutlery and sauces. */
  packExtras: z
    .array(z.object({ name: Name, nameAr: z.string().trim().max(120).nullable() }))
    .max(12)
    .default([
      { name: 'Cutlery', nameAr: 'أدوات المائدة' },
      { name: 'Napkins', nameAr: 'مناديل' },
      { name: 'Sauces', nameAr: 'الصلصات' },
    ]),
})
export type OrderingSettings = z.infer<typeof OrderingSettings>

export const TicketLine = z.object({
  id: Id,
  /** The line of the order this is. */
  lineId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int(),
  soldBy: z.enum(['portion', 'weight', 'open']),
  options: z.array(
    z.object({
      name: z.string(),
      nameAr: z.string().nullable(),
      qty: z.int(),
      onSide: z.boolean().optional(),
    }),
  ),
  /** The set menu this dish belongs to. */
  setName: z.string().nullable(),
  seat: Seat,
  note: z.string().nullable(),
  leaveOut: z.array(z.string()),
  allergyConflicts: z.array(Allergen),
  allergyConfirmedBy: z.string().nullable(),
  /** Said on the ticket: pork keeps its own board and pan, alcohol its own age. */
  holds: z.array(z.enum(['pork', 'alcohol'])).default([]),
  ready: z.boolean(),
  cancelled: z.boolean(),
  /** Minutes after the ticket is started at which to start this dish. Only when dishes are timed together. */
  startAfterMinutes: z.int().nullable().default(null),
})
export type TicketLine = z.infer<typeof TicketLine>

export const Ticket = z.object({
  id: Id,
  orderId: Id,
  orderNumber: z.int(),
  channel: Channel,
  practice: z.boolean(),
  /** Whose food it is, where one kitchen cooks for several brands. */
  brand: z.string().nullable(),
  tableNames: z.array(z.string()),
  handover: Handover.nullable(),
  car: z.string().nullable(),
  customerName: z.string().nullable(),
  covers: z.int().nullable(),
  waiterName: z.string().nullable(),
  stationId: Id.nullable(),
  stationName: z.string().nullable(),
  stationNameAr: z.string().nullable(),
  course: Course,
  state: KitchenState,
  /** When a pre-order is wanted. */
  dueAt: IsoDateTime.nullable(),
  rush: z.boolean(),
  /** A child's food: made first. */
  forChildren: z.boolean().default(false),
  /** To be on the table as the fast is broken. */
  atMaghrib: z.boolean().default(false),
  /** Cooked a second time because it came back. */
  again: z.boolean().default(false),
  recalled: z.boolean(),
  /** Every allergy known for the order, shown on top of the ticket. */
  allergies: z.array(Allergen),
  /** Those the kitchen has not yet said it saw. While there are any, nothing on the ticket moves on. */
  unseenAllergies: z.array(Allergen),
  allergySeenBy: z.string().nullable(),
  note: z.string().nullable(),
  firedAt: IsoDateTime.nullable(),
  releaseAt: IsoDateTime.nullable(),
  readyAt: IsoDateTime.nullable(),
  startedAt: IsoDateTime.nullable().default(null),
  /** Its bag still has to be ticked before it can be handed over. */
  toPack: z.boolean().default(false),
  /** Late once the clock passes this. */
  dueBy: IsoDateTime.nullable(),
  lines: z.array(TicketLine),
})
export type Ticket = z.infer<typeof Ticket>

/** How to make one dish as it was ordered. */
export const RecipeCard = z.object({
  name: z.string(),
  nameAr: z.string().nullable(),
  pictureFileId: Id.nullable(),
  prepMinutes: z.int().nullable(),
  /** What the amounts are for: one portion, or the weight sold (milligrams x 1000). */
  soldBy: z.enum(['portion', 'weight', 'open']),
  qty: z.int(),
  options: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int() })),
  leaveOut: z.array(z.string()),
  note: z.string().nullable(),
  allergens: z.array(Allergen),
  /** Photos of how the plate should look when it leaves the kitchen. */
  platePhotoIds: z.array(Id),
  /** The language of the steps shown, when somebody wrote them in the cook's. Null: as the recipe has them. */
  stepsLanguage: CookLanguage.nullable(),
  /** Empty when nobody has written a recipe. */
  ingredients: z.array(
    z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int(), unit: z.string() }),
  ),
  steps: z.array(z.string()),
})
export type RecipeCard = z.infer<typeof RecipeCard>

const PackItem = z.object({
  /** The line, or "extra:<name>" for what goes into every bag. */
  key: z.string(),
  name: z.string(),
  nameAr: z.string().nullable(),
  checked: z.boolean(),
})
export const Packing = z.object({
  orderId: Id,
  orderNumber: z.int(),
  customerName: z.string().nullable(),
  channel: Channel,
  allergies: z.array(Allergen),
  items: z.array(
    PackItem.extend({
      qty: z.int(),
      soldBy: z.enum(['portion', 'weight', 'open']),
      detail: z.string(),
      detailAr: z.string(),
    }),
  ),
  extras: z.array(PackItem),
  bags: z.int(),
  /** Everything there now was ticked and the bag closed. */
  packed: z.boolean(),
})
export type Packing = z.infer<typeof Packing>

export const KitchenBoard = z.object({
  recipeCards: z.boolean(),
  stations: z.array(Station),
  tickets: z.array(Ticket),
  /** Ready and not yet taken to anybody: what the person at the pass sends out. */
  toHandOut: z.array(Ticket),
  /** Bumped off in the last while, newest first, so a mistake can be recalled. */
  done: z.array(Ticket),
  /** What is still to be made, added up. */
  allDay: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int() })),
})
export type KitchenBoard = z.infer<typeof KitchenBoard>

export const HistoryRow = z.object({
  id: Id,
  number: z.int(),
  businessDay: IsoDate,
  openedAt: IsoDateTime,
  closedAt: IsoDateTime.nullable(),
  channel: Channel,
  status: z.enum(['open', 'closed', 'cancelled']),
  tableNames: z.array(z.string()),
  covers: z.int().nullable(),
  customerName: z.string().nullable(),
  waiterName: z.string().nullable(),
  totalFils: z.int(),
  discountFils: z.int(),
  dueAt: IsoDateTime.nullable(),
  cancelledLines: z.int(),
  changedAfterBill: z.boolean(),
})
export type HistoryRow = z.infer<typeof HistoryRow>

export const HistoryEntry = z.object({
  id: Id,
  at: IsoDateTime,
  who: z.string().nullable(),
  approvedBy: z.string().nullable(),
  action: z.string(),
  details: z.record(z.string(), z.unknown()),
})

/** One order with everything that happened to it. */
export const OrderHistoryDetail = z.object({
  order: Order,
  payments: z.array(
    z.object({
      checkId: Id,
      method: PaymentMethod,
      amountFils: z.int(),
      tipFils: z.int(),
      at: IsoDateTime,
    }),
  ),
  log: z.array(HistoryEntry),
})
export type OrderHistoryDetail = z.infer<typeof OrderHistoryDetail>

const LineParams = IdParams
const branch = { scope: 'branch' } as const
const take = { ...branch, access: 'ordering.take_orders' } as const

/** What a fire drill pretends is gone. */
export const DrillKind = z.enum(['no_card', 'no_internet'])
export type DrillKind = z.infer<typeof DrillKind>

export const PracticeStatus = z.object({
  /** The asker's practice is a ten-minute drill. */
  drill: DrillKind.nullable().default(null),
  /** What of the drill has been done. */
  done: z.object({ sent: z.boolean(), paid: z.boolean() }).default({ sent: false, paid: false }),
  /** Whether the person asking is practising in this branch. */
  on: z.boolean(),
  endsAt: IsoDateTime.nullable(),
  people: z.array(
    z.object({ userId: Id, userName: z.string(), startedAt: IsoDateTime, endsAt: IsoDateTime }),
  ),
})
export type PracticeStatus = z.infer<typeof PracticeStatus>

export const orderingApi = {
  practice: endpoint({
    method: 'GET',
    path: '/ordering/practice',
    summary: 'Who is practising in this branch',
    access: 'session',
    scope: 'branch',
    response: PracticeStatus,
  }),
  startPractice: endpoint({
    method: 'POST',
    path: '/ordering/practice',
    summary: 'Start a training shift on this screen',
    access: 'ordering.practice',
    // A waiter starts on the shared till and a manager puts in their PIN.
    approval: true,
    scope: 'branch',
    body: z.object({ drill: DrillKind.optional() }),
    response: PracticeStatus,
  }),
  stopPractice: endpoint({
    method: 'POST',
    path: '/ordering/practice/stop',
    summary: 'End a training shift',
    access: 'session',
    scope: 'branch',
    body: z.object({ userId: Id.optional() }),
    response: PracticeStatus,
  }),
  spendPerGuest: endpoint({
    method: 'GET',
    path: '/ordering/spend-per-guest',
    summary: 'What a guest has spent on average lately, to put a value on bookings ahead',
    ...branch,
    access: 'reservations.view_report',
    response: z.object({ fils: z.int().nullable() }),
  }),
  board: endpoint({
    method: 'GET',
    path: '/ordering/board',
    summary: 'Open orders and what each table is waiting for',
    ...take,
    response: z.object({
      orders: z.array(OrderSummary),
      /** Tables whose party paid and left, and that nobody has cleared yet. */
      toClear: z.array(Id),
    }),
  }),
  noteUnsent: endpoint({
    method: 'PUT',
    path: '/ordering/orders/:id/unsent',
    summary: 'Say how many items this device holds and has not sent',
    ...take,
    params: IdParams,
    body: UnsentInput,
    response: Ok,
  }),
  noteCounterUnsent: endpoint({
    method: 'PUT',
    path: '/ordering/unsent/counter',
    summary: 'Say what is on this device’s counter sale',
    ...take,
    body: UnsentInput,
    response: Ok,
  }),
  unsentByDevice: endpoint({
    method: 'GET',
    path: '/ordering/unsent/devices',
    summary: 'Which devices hold items that are not sent',
    ...take,
    response: z.array(LostDevice),
  }),
  popularItems: endpoint({
    method: 'GET',
    path: '/ordering/popular-items',
    summary: 'What this branch sells most, for the first page of the order screen',
    ...take,
    response: z.array(Id),
  }),
  openOrder: endpoint({
    method: 'POST',
    path: '/ordering/orders',
    summary: 'Open an order, or get the one already open on the table',
    ...take,
    body: OpenOrderInput,
    response: Order,
  }),
  order: endpoint({
    method: 'GET',
    path: '/ordering/orders/:id',
    summary: 'One order with its lines and checks',
    ...take,
    params: IdParams,
    response: Order,
  }),
  updateOrder: endpoint({
    method: 'PATCH',
    path: '/ordering/orders/:id',
    summary: 'Change covers, notes, allergies or contact details',
    ...take,
    params: IdParams,
    body: OrderChanges,
    response: Order,
  }),
  attachGuest: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/guest',
    summary: 'Say which guest is here, so that their allergies and wishes apply',
    ...take,
    params: IdParams,
    body: z.object({ guestId: Id }),
    response: Order,
  }),
  boughtTogether: endpoint({
    method: 'GET',
    path: '/ordering/bought-together',
    summary: 'For each dish, what is most often bought with it in this branch',
    ...take,
    response: z.object({ items: z.record(Id, z.array(Id)) }),
  }),
  addLines: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/lines',
    summary: 'Add items, and send them if asked',
    ...take,
    approval: true,
    params: IdParams,
    body: AddLinesInput,
    response: Order,
  }),
  changeLine: endpoint({
    method: 'PUT',
    path: '/ordering/lines/:id',
    summary: 'Change an item that has not been sent',
    ...take,
    params: LineParams,
    body: OrderLineInput,
    response: Order,
  }),
  removeLine: endpoint({
    method: 'POST',
    path: '/ordering/lines/:id/remove',
    summary: 'Take off an item that has not been sent',
    ...take,
    params: LineParams,
    response: Order,
  }),
  cancelLine: endpoint({
    method: 'POST',
    path: '/ordering/lines/:id/cancel',
    summary: 'Cancel a sent item, with a reason and whether it was made',
    ...take,
    approval: true,
    params: LineParams,
    body: z.object({
      reason: z.string().trim().min(1).max(200),
      made: z.boolean(),
      /** Cancel only part of the quantity. */
      qty: z.int().min(1).optional(),
    }),
    response: Order,
  }),
  send: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/send',
    summary: 'Send unsent items to the kitchen and bar',
    ...take,
    approval: true,
    params: IdParams,
    body: SendInput,
    response: Order,
  }),
  fire: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/fire',
    summary: 'Start a held course, now or in a few minutes',
    ...take,
    params: IdParams,
    body: z.object({
      /** Every held course when left out. */
      course: Course.optional(),
      inMinutes: z.int().min(1).max(240).optional(),
    }),
    response: Order,
  }),
  setSeat: endpoint({
    method: 'PUT',
    path: '/ordering/lines/:id/seat',
    summary: 'Who a dish is for, also after it was sent',
    ...take,
    params: IdParams,
    body: z.object({ seat: Seat }),
    response: Order,
  }),
  repeatLastVisit: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/repeat-last-visit',
    summary: 'Order what this guest had last time',
    ...take,
    params: IdParams,
    body: z.object({ confirmAllergy: z.boolean().default(false) }),
    response: Order,
  }),
  setPrice: endpoint({
    method: 'PUT',
    path: '/ordering/lines/:id/price',
    summary: 'Charge another price for a dish',
    ...branch,
    access: 'ordering.change_price',
    approval: true,
    params: IdParams,
    body: z.object({ unitPriceFils: z.int().min(0).max(100_000_000), reason: Name }),
    response: Order,
  }),
  tableCleared: endpoint({
    method: 'POST',
    path: '/ordering/tables/:id/cleared',
    summary: 'A table was cleared and can be given away',
    ...take,
    params: IdParams,
    response: Ok,
  }),
  rush: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/rush',
    summary: 'Ask the kitchen to hurry what it has for this order',
    ...take,
    params: IdParams,
    response: Order,
  }),
  repeatRound: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/repeat',
    summary: 'Order the last round again',
    ...take,
    params: IdParams,
    body: z.object({ confirmAllergy: z.boolean().default(false) }),
    response: Order,
  }),
  addCode: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/code',
    summary: 'Type a coupon code on an order',
    ...take,
    params: IdParams,
    body: z.object({ code: z.string().trim().min(4).max(20) }),
    response: Order,
  }),
  addDiscount: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/discounts',
    summary: 'Give a discount on a line or the whole order',
    ...branch,
    access: 'ordering.discount',
    approval: true,
    params: IdParams,
    body: z.object({
      lineId: Id.nullish(),
      kind: DiscountKind,
      value: z.int().min(0).max(100_000_000).default(0),
      reason: z.string().trim().min(1).max(200),
    }),
    response: Order,
  }),
  removeDiscount: endpoint({
    method: 'POST',
    path: '/ordering/discounts/:id/remove',
    summary: 'Take a discount off again',
    ...branch,
    access: 'ordering.discount',
    approval: true,
    params: IdParams,
    response: Order,
  }),
  setTables: endpoint({
    method: 'PUT',
    path: '/ordering/orders/:id/tables',
    summary: 'Move to another table, or join and unjoin tables',
    ...take,
    params: IdParams,
    body: z.object({ tableIds: z.array(Id).max(20) }),
    response: Order,
  }),
  moveLines: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/move',
    summary: 'Move items to another order or table',
    ...take,
    params: IdParams,
    body: z.object({
      lineIds: z.array(Id).min(1).max(300),
      toOrderId: Id.optional(),
      toTableId: Id.optional(),
      /** A person checked with the guests that food and allergies that meet by this move are all right. */
      confirmAllergy: z.boolean().default(false),
    }),
    response: z.object({ from: Order, to: Order }),
  }),
  handOver: endpoint({
    method: 'PUT',
    path: '/ordering/orders/:id/waiter',
    summary: 'Give the order to another waiter',
    ...take,
    params: IdParams,
    body: z.object({ userId: Id }),
    response: Order,
  }),
  staff: endpoint({
    method: 'GET',
    path: '/ordering/staff',
    summary: 'People an order can be handed to',
    ...take,
    response: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })),
  }),
  guestSeen: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/guest-seen',
    summary: 'What a guest ordered has been seen',
    ...take,
    params: IdParams,
    response: Order,
  }),
  takeOrderDeposit: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/deposit',
    summary: 'Take a deposit for an order',
    access: 'payments.take',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      paymentId: Id,
      method: z.enum(['cash', 'card', 'bank_transfer']),
      amountFils: z.int().min(1).max(100_000_000),
    }),
    response: Order,
  }),
  cancelOrder: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/cancel',
    summary: 'Cancel a whole order that nothing was paid on',
    ...take,
    approval: true,
    params: IdParams,
    body: z.object({
      reason: z.string().trim().min(1).max(200),
      made: z.boolean().default(false),
      /** Needed when a deposit is held for the order. */
      deposit: z.enum(['keep', 'give_back']).optional(),
    }),
    response: Order,
  }),
  askBill: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/bill-asked',
    summary: 'The table asked for the bill',
    ...take,
    params: IdParams,
    response: Order,
  }),
  split: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/split',
    summary: 'Split what is still open into checks, or put it back together',
    ...take,
    params: IdParams,
    body: SplitInput,
    response: Order,
  }),
  printBill: endpoint({
    method: 'POST',
    path: '/ordering/checks/:id/bill',
    summary: 'Get a bill to print. Every request is recorded',
    ...take,
    params: IdParams,
    response: z.object({ ok: z.literal(true) }),
  }),
  bill: endpoint({
    method: 'GET',
    path: '/ordering/checks/:id/bill',
    summary: 'The bill as last asked for',
    ...take,
    params: IdParams,
    response: Bill,
  }),
  payQr: endpoint({
    method: 'GET',
    path: '/ordering/checks/:id/pay-qr',
    summary: 'The code that pays this bill from a phone',
    ...take,
    params: IdParams,
    response: PayQr,
  }),
  setBuyer: endpoint({
    method: 'PUT',
    path: '/ordering/checks/:id/buyer',
    summary: 'Company details for the tax invoice, before payment',
    ...take,
    params: IdParams,
    body: z.object({ buyer: Buyer.nullable() }),
    response: Order,
  }),
  closeFree: endpoint({
    method: 'POST',
    path: '/ordering/checks/:id/close-free',
    summary: 'Close a check with nothing to pay',
    ...take,
    params: IdParams,
    response: Order,
  }),
  idCheck: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/id-check',
    summary: 'Answer the ID question for alcohol or shisha',
    ...take,
    params: IdParams,
    body: z.object({
      kind: ServeKind,
      outcome: z.enum(['passed', 'refused']),
      document: z.enum(['emirates_id', 'passport', 'driving_licence', 'gcc_id', 'none']),
      reason: z.enum(['under_age', 'no_id']).nullish(),
    }),
    response: Order,
  }),
  acceptGuestLines: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/accept',
    summary: 'Accept or refuse what a guest ordered from their phone',
    ...take,
    params: IdParams,
    body: z.object({ accept: z.boolean(), reason: OptionalText, confirmAllergy: z.boolean().default(false) }),
    response: Order,
  }),

  serve: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/served',
    summary: 'Everything ready was handed to the guest',
    ...take,
    params: IdParams,
    response: Order,
  }),

  kitchen: endpoint({
    method: 'GET',
    path: '/ordering/kitchen',
    summary: 'Tickets for one station, or all of them',
    ...branch,
    access: 'ordering.run_kitchen',
    query: z.object({ stationId: Id.optional() }),
    response: KitchenBoard,
  }),
  offerSettings: endpoint({
    method: 'GET',
    path: '/ordering/offer',
    summary: 'The offer on the slips that go out with orders',
    ...branch,
    access: 'ordering.view_history',
    response: OfferSettings,
  }),
  saveOffer: endpoint({
    method: 'PUT',
    path: '/ordering/offer',
    summary: 'Change the next-order offer of this branch',
    ...branch,
    access: 'ordering.setup',
    body: OfferSettings,
    response: OfferSettings,
  }),
  offerReport: endpoint({
    method: 'GET',
    path: '/ordering/offer/report',
    summary: 'Slips handed out and how many came back',
    ...branch,
    access: 'ordering.view_history',
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: OfferReport,
  }),
  offerSlip: endpoint({
    method: 'GET',
    path: '/ordering/orders/:id/offer',
    summary: 'The slip of one order, to print from a browser',
    ...branch,
    access: 'session',
    params: IdParams,
    response: OfferSlip,
  }),
  packing: endpoint({
    method: 'GET',
    path: '/ordering/orders/:id/packing',
    summary: 'What goes into the bag of an order',
    ...branch,
    access: 'session',
    params: IdParams,
    response: Packing,
  }),
  tickPacking: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/packing/tick',
    summary: 'Something is in the bag, or out again',
    ...branch,
    access: 'session',
    params: IdParams,
    body: z.object({ key: z.string().min(1).max(130), checked: z.boolean() }),
    response: Packing,
  }),
  finishPacking: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/packing/done',
    summary: 'The bag is closed: print its labels',
    ...branch,
    access: 'session',
    params: IdParams,
    body: z.object({ bags: z.int().min(1).max(12) }),
    response: Packing,
  }),
  recipeCard: endpoint({
    method: 'GET',
    path: '/ordering/ticket-lines/:id/recipe',
    summary: 'How to make one dish on a ticket',
    ...branch,
    access: 'ordering.run_kitchen',
    params: IdParams,
    /** The language the cook reads: steps written in it are given instead of the recipe's own. */
    query: z.object({ language: CookLanguage.optional() }),
    response: RecipeCard,
  }),
  bumpTicket: endpoint({
    method: 'POST',
    path: '/ordering/tickets/:id/bump',
    summary: 'Move a ticket one step on',
    ...branch,
    access: 'session',
    params: IdParams,
    /** sawAllergies says "I saw the allergy". On a ticket already cooking it only says that. */
    body: z.object({ from: KitchenState, sawAllergies: z.array(Allergen).max(14).optional() }),
    response: Ok,
  }),
  bumpLine: endpoint({
    method: 'POST',
    path: '/ordering/ticket-lines/:id/bump',
    summary: 'Mark one dish ready, or not ready again',
    ...branch,
    access: 'ordering.run_kitchen',
    params: IdParams,
    body: z.object({ ready: z.boolean() }),
    response: Ok,
  }),
  recallTicket: endpoint({
    method: 'POST',
    path: '/ordering/tickets/:id/recall',
    summary: 'Bring a finished ticket back',
    ...branch,
    access: 'ordering.run_kitchen',
    params: IdParams,
    response: Ok,
  }),
  pickup: endpoint({
    method: 'GET',
    path: '/ordering/pickup',
    summary: 'Order numbers being prepared and ready, for the screen guests watch',
    ...branch,
    access: 'device',
    response: z.object({ preparing: z.array(z.int()), ready: z.array(z.int()) }),
  }),

  stations: endpoint({
    method: 'GET',
    path: '/ordering/stations',
    summary: 'Kitchen stations of this branch',
    ...branch,
    access: 'ordering.setup',
    response: z.array(Station),
  }),
  saveStation: endpoint({
    method: 'PUT',
    path: '/ordering/stations/:id',
    summary: 'Add or change a kitchen station',
    ...branch,
    access: 'ordering.setup',
    params: IdParams,
    body: StationInput,
    response: Ok,
  }),
  reasons: endpoint({
    method: 'GET',
    path: '/ordering/reasons',
    summary: 'Reasons offered when cancelling or discounting',
    access: 'session',
    response: z.array(Reason),
  }),
  saveReason: endpoint({
    method: 'PUT',
    path: '/ordering/reasons/:id',
    summary: 'Add or change a reason',
    access: 'ordering.setup',
    wholeCompany: true,
    params: IdParams,
    body: ReasonInput,
    response: Ok,
  }),
  settings: endpoint({
    method: 'GET',
    path: '/ordering/settings',
    summary: 'Ordering rules of this branch',
    ...branch,
    access: 'session',
    response: OrderingSettings,
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/ordering/settings',
    summary: 'Change the ordering rules of this branch',
    ...branch,
    access: 'ordering.setup',
    body: OrderingSettings,
    response: OrderingSettings,
  }),
  history: endpoint({
    method: 'GET',
    path: '/ordering/history',
    summary: 'Past and present orders',
    ...branch,
    access: 'ordering.view_history',
    query: Page.extend({
      from: IsoDate.optional(),
      to: IsoDate.optional(),
      q: z.string().max(60).optional(),
    }),
    response: paged(HistoryRow),
  }),
  historyDetail: endpoint({
    method: 'GET',
    path: '/ordering/history/:id',
    summary: 'One order with everything that happened to it',
    ...branch,
    access: 'ordering.view_history',
    params: IdParams,
    response: OrderHistoryDetail,
  }),
}
export * from './found.ts'
export * from './surplus.ts'
