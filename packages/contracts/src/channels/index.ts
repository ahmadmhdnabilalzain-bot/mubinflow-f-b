import { z } from 'zod'
import { ConnectorInfo, ConnectorValues } from '../shared/connectors.ts'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok, OptionalText } from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'

/** Public contract of the channels module: delivery apps, their payouts, and own drivers. */

export const APP_KEYS = ['talabat', 'deliveroo', 'careem', 'noon', 'keeta', 'smiles', 'other'] as const
export const DeliveryAppKey = z.enum(APP_KEYS)
export type DeliveryAppKey = z.infer<typeof DeliveryAppKey>

/** by_hand: staff type the orders in from the app's own tablet. test: the built-in pretend app. */
export const AppMode = z.enum(['by_hand', 'test', 'connected'])
export type AppMode = z.infer<typeof AppMode>

export const StoreState = z.enum(['open', 'busy', 'closed'])
export type StoreState = z.infer<typeof StoreState>

/** Who the contract with the app says sells the food to the guest. It decides who the tax invoice is made out to. */
export const VatSeller = z.enum(['restaurant', 'app'])

export const AppRules = z.object({
  autoAccept: z.boolean(),
  /** Larger orders wait for a person. */
  autoMaxFils: z.int().min(0).max(100_000_000),
  /** With this many orders being cooked already, the next one waits for a person. */
  autoMaxCooking: z.int().min(1).max(500),
  /** A note may name an allergy, so a person reads it first. */
  autoHoldNotes: z.boolean(),
  /** An order whose prices are not the app menu's waits for a person. */
  autoHoldPrices: z.boolean().default(true),
  /** A manager is told when an order was not answered for this long. */
  alertAfterMinutes: z.int().min(1).max(60),
  /** An order that reaches the till this long after the guest placed it is not cooked without asking. */
  lateAfterMinutes: z.int().min(2).max(120),
  /** What happens to new orders while the branch's own computer cannot be reached. */
  whenCutOff: z.enum(['refuse', 'wait']),
  /** Bags and boxes for one order, for the profit figures. */
  packagingFils: z.int().min(0).max(100_000),
})
export type AppRules = z.infer<typeof AppRules>

export const AppTerms = z.object({
  commissionBp: z.int().min(0).max(6_000),
  /** full_price: on the menu price, before the restaurant's own discount. */
  commissionOn: z.enum(['full_price', 'after_discount']),
  feePerOrderFils: z.int().min(0).max(100_000),
})
export type AppTerms = z.infer<typeof AppTerms>

export const AppPricing = z.object({
  /** Added to the usual price on this app, in basis points. */
  markupBp: z.int().min(-5_000).max(20_000),
  /** App prices are rounded up to this step. 1 leaves them as they come out. */
  roundToFils: z.int().min(1).max(1_000),
})
export type AppPricing = z.infer<typeof AppPricing>

export const AppInput = z.object({
  app: DeliveryAppKey,
  name: Name,
  mode: AppMode,
  /** The app's own number for this outlet. */
  storeRef: OptionalText,
  /** With mode "connected": which company's interface the orders come through. */
  connector: z.string().max(40).nullish(),
  /** What that company asks for. A secret left empty stays. */
  fields: ConnectorValues.default({}),
  vatSeller: VatSeller,
  /** The app company, when the invoice is made out to it. */
  appCompany: z
    .object({
      name: Name,
      trn: z.string().regex(/^1\d{13}3$/, '15 digits, starting with 1 and ending with 3'),
      address: z.string().trim().min(1).max(300),
    })
    .nullish(),
  rules: AppRules,
  terms: AppTerms,
  pricing: AppPricing,
  archived: z.boolean().default(false),
})
export type AppInput = z.input<typeof AppInput>

export const DeliveryAppAccount = z.object({
  id: Id,
  branchId: Id,
  app: DeliveryAppKey,
  name: z.string(),
  mode: AppMode,
  storeRef: z.string().nullable(),
  connector: z.string().nullable(),
  values: ConnectorValues,
  /** The secrets already saved, by name. */
  saved: z.array(z.string()),
  vatSeller: VatSeller,
  appCompany: z.object({ name: z.string(), trn: z.string(), address: z.string() }).nullable(),
  rules: AppRules,
  terms: AppTerms,
  pricing: AppPricing,
  archived: z.boolean(),
  store: z.object({ state: StoreState, busyMinutes: z.int().nullable() }),
  /** Where a connected app sends its orders. */
  webhookPath: z.string().nullable(),
  /** The last time the app could not be told something. */
  sendProblem: z.string().nullable(),
})
export type DeliveryAppAccount = z.infer<typeof DeliveryAppAccount>

export const AppKind = z.object({
  app: DeliveryAppKey,
  /** Why orders cannot arrive by themselves yet. Null when they can. */
  missing: z.enum(['partner_approval', 'no_public_route']).nullable(),
})

export const AppOrderState = z.enum(['waiting', 'accepted', 'ready', 'handed_over', 'rejected', 'cancelled'])
export type AppOrderState = z.infer<typeof AppOrderState>

export const AppOrderProblem = z.enum([
  'unknown_item',
  'price_differs',
  'total_differs',
  'came_late',
  'cancelled_after_handover',
  'cannot_cook',
  /** A note speaks of an allergy: a person reads it before anything is cooked. */
  'allergy',
  /** Our own driver is to take it, and the app sent no address. */
  'no_address',
])
export type AppOrderProblem = z.infer<typeof AppOrderProblem>

export const AppOrderLine = z.object({
  /** What the app calls the item. */
  sku: z.string(),
  name: z.string(),
  qty: z.int().positive(),
  unitFils: z.int().min(0),
  options: z.array(
    z.object({ sku: z.string(), name: z.string(), qty: z.int().positive(), priceFils: z.int().min(0) }),
  ),
  note: z.string().nullable(),
  /** The dish of ours it is, or null when nothing matches. */
  menuItemId: Id.nullable(),
})
export type AppOrderLine = z.infer<typeof AppOrderLine>

export const AppOrder = z.object({
  id: Id,
  appId: Id,
  app: DeliveryAppKey,
  appName: z.string(),
  ref: z.string(),
  code: z.string(),
  source: z.enum(['app', 'hand']),
  state: AppOrderState,
  orderId: Id.nullable(),
  orderNumber: z.int().nullable(),
  totalFils: z.int(),
  discountFils: z.int(),
  customerName: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  note: z.string().nullable(),
  /** Delivered by the restaurant's own driver, not the app's rider. */
  ownDelivery: z.boolean(),
  lines: z.array(AppOrderLine),
  problems: z.array(AppOrderProblem),
  reason: z.string().nullable(),
  placedAt: IsoDateTime,
  businessDay: IsoDate,
  invoiced: z.boolean(),
})
export type AppOrder = z.infer<typeof AppOrder>

/** An item as it stands on one app. */
export const AppMenuItem = z.object({
  menuItemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  section: z.string(),
  sectionAr: z.string().nullable(),
  basePriceFils: z.int(),
  priceFils: z.int(),
  ownPriceFils: z.int().nullable(),
  leftOut: z.boolean(),
  /** The law keeps it off delivery apps. */
  notAllowed: z.boolean(),
  soldOut: z.boolean(),
  /** Null when there is no picture the app may be given. */
  pictureFileId: Id.nullable(),
  allergens: z.array(Allergen),
  problems: z.array(
    z.enum(['no_arabic_name', 'no_picture', 'ai_picture', 'picture_needs_credit', 'no_price']),
  ),
  options: z.array(
    z.object({
      optionId: Id,
      group: z.string(),
      name: z.string(),
      nameAr: z.string().nullable(),
      priceFils: z.int(),
      required: z.boolean(),
      isDefault: z.boolean(),
      soldOut: z.boolean(),
    }),
  ),
})
export type AppMenuItem = z.infer<typeof AppMenuItem>

export const AppMenu = z.object({
  items: z.array(AppMenuItem),
  /** Names the app has sent that are no dish of ours yet. */
  unmatched: z.array(z.object({ externalId: z.string(), name: z.string() })),
  /** Names of the app that somebody has said the dish of. */
  matches: z.array(z.object({ externalId: z.string(), name: z.string(), menuItemId: Id, dish: z.string() })),
  sentAt: IsoDateTime.nullable(),
})
export type AppMenu = z.infer<typeof AppMenu>

export const TypedOrderInput = z.object({
  appId: Id,
  /** The number on the app's tablet. */
  code: z.string().trim().min(1).max(40),
  lines: z
    .array(
      z.object({
        menuItemId: Id,
        qty: z.int().min(1).max(99),
        optionIds: z.array(Id).max(40).default([]),
        note: OptionalText,
      }),
    )
    .min(1)
    .max(60),
  note: OptionalText,
  /** The discount the restaurant pays for, as the tablet shows it. */
  discountFils: z.int().min(0).default(0),
  /** Own drivers take it out. */
  ownDelivery: z.boolean().default(false),
  customerName: OptionalText,
  phone: OptionalText,
  address: OptionalText,
})
export type TypedOrderInput = z.input<typeof TypedOrderInput>

export const OrderQueue = z.object({
  waiting: z.array(AppOrder),
  active: z.array(AppOrder),
  recent: z.array(AppOrder),
  apps: z.array(DeliveryAppAccount),
  /** Orders cannot reach this till at the moment, or did not for a while. */
  cutOff: z.boolean(),
})
export type OrderQueue = z.infer<typeof OrderQueue>

// Payouts

export const STATEMENT_COLUMNS = [
  'ref',
  'net',
  'date',
  'gross',
  'commission',
  'commissionVat',
  'promotion',
  'refund',
  'otherFees',
] as const
export const StatementColumn = z.enum(STATEMENT_COLUMNS)
export type StatementColumn = z.infer<typeof StatementColumn>

const Amount = z
  .string()
  .trim()
  .max(20)
  .regex(/^(-?[\d,]*(\.\d{1,2})?)?$/, 'amount')

export const StatementInput = z.object({
  appId: Id,
  fileName: z.string().trim().max(200),
  /** The day the money was paid. */
  paidOn: IsoDate,
  /** What reached the bank, when it is known. */
  receivedFils: z.int().nullish(),
  /** The column of the file each field was found in, to offer again next time. */
  columns: z.partialRecord(StatementColumn, z.string().max(120)),
  rows: z
    .array(
      z.object({
        ref: z.string().trim().max(60),
        net: Amount,
        date: z.string().trim().max(30).default(''),
        gross: Amount.default(''),
        commission: Amount.default(''),
        commissionVat: Amount.default(''),
        promotion: Amount.default(''),
        refund: Amount.default(''),
        otherFees: Amount.default(''),
      }),
    )
    .min(1)
    .max(10_000),
})
export type StatementInput = z.input<typeof StatementInput>

export const DifferenceKind = z.enum([
  'not_ours',
  'missing',
  'value_differs',
  'commission_differs',
  'vat_differs',
  'refund',
  'promotion',
  'other_fee',
  'net_differs',
  'cancelled_charged',
  'paid_twice',
  'listed_twice',
  'bank_differs',
])
export type DifferenceKind = z.infer<typeof DifferenceKind>

export const Difference = z.object({
  id: Id,
  statementId: Id,
  kind: DifferenceKind,
  ref: z.string().nullable(),
  orderDay: IsoDate.nullable(),
  expectedFils: z.int(),
  actualFils: z.int(),
  /** Money the app still owes for this. */
  claimFils: z.int(),
  state: z.enum(['open', 'paid', 'accepted', 'reversed']),
  /** The sale can be reversed: the whole order was refunded. */
  canReverse: z.boolean(),
})
export type Difference = z.infer<typeof Difference>

export const Statement = z.object({
  id: Id,
  appId: Id,
  appName: z.string(),
  fileName: z.string(),
  paidOn: IsoDate,
  from: IsoDate.nullable(),
  to: IsoDate.nullable(),
  orders: z.int(),
  netFils: z.int(),
  receivedFils: z.int().nullable(),
  claimFils: z.int(),
  bookedAt: IsoDateTime.nullable(),
})
export type Statement = z.infer<typeof Statement>

export const StatementDetail = Statement.extend({
  commissionFils: z.int(),
  commissionVatFils: z.int(),
  differences: z.array(Difference),
})
export type StatementDetail = z.infer<typeof StatementDetail>

export const ProfitRow = z.object({
  appId: Id,
  appName: z.string(),
  orders: z.int(),
  /** Without VAT, after the restaurant's own discounts. */
  salesFils: z.int(),
  discountFils: z.int(),
  commissionFils: z.int(),
  packagingFils: z.int(),
  foodFils: z.int(),
  /** Advertising bought from the app in these days. */
  adsFils: z.int(),
  profitFils: z.int(),
  /** Some dishes have no full recipe, so the food cost is too low. */
  costIncomplete: z.boolean(),
})
export type ProfitRow = z.infer<typeof ProfitRow>

export const DishProfitRow = z.object({
  appId: Id,
  appName: z.string(),
  menuItemId: Id.nullable(),
  name: z.string(),
  nameAr: z.string().nullable(),
  /** In milli-units: 2000 is two portions. */
  qty: z.int(),
  orders: z.int(),
  /** Orders on no payout file yet: their commission is worked out from the contract. */
  estimatedOrders: z.int(),
  salesFils: z.int(),
  /** The restaurant's own discounts, already off the sales. */
  offersFils: z.int(),
  commissionFils: z.int(),
  /** Refunds, promotions and charges the app took beyond the commission, as its files showed. */
  deductionsFils: z.int(),
  packagingFils: z.int(),
  foodFils: z.int(),
  profitFils: z.int(),
  costIncomplete: z.boolean(),
})
export type DishProfitRow = z.infer<typeof DishProfitRow>

export const AdSpend = z.object({
  id: Id,
  appId: Id,
  appName: z.string(),
  day: IsoDate,
  /** Without VAT. Negative on an entry that takes another back. */
  amountFils: z.int(),
  note: z.string(),
  /** It takes another entry back, or was taken back itself. */
  settled: z.boolean(),
})
export type AdSpend = z.infer<typeof AdSpend>

export const AdSpendInput = z.object({
  appId: Id,
  day: IsoDate,
  amountFils: z.int().min(1).max(100_000_000),
  note: z.string().trim().max(200).default(''),
})

// Own drivers

export const DRIVER_DOCUMENTS = [
  'licence',
  'rider_permit',
  'rider_certificate',
  'registration',
  'insurance',
  'visa',
  'health_card',
] as const
export const DriverDocument = z.enum(DRIVER_DOCUMENTS)
export type DriverDocument = z.infer<typeof DriverDocument>

export const DriverInput = z.object({
  name: Name,
  phone: z.string().trim().max(40).nullish(),
  /** The person who signs in as this driver. */
  userId: Id.nullish(),
  plate: z.string().trim().max(30).nullish(),
  expires: z.partialRecord(DriverDocument, IsoDate.nullable()).default({}),
  active: z.boolean().default(true),
  /** What a driver earns on top of pay from payroll: for each time out, and for each hour on duty. */
  payPerTripFils: z.int().min(0).max(100_000).default(0),
  payPerHourFils: z.int().min(0).max(100_000).default(0),
  /** The day the rider agreed, this summer, to ride between 12:30 and 15:00. Empty: they did not. */
  middayConsentOn: IsoDate.nullish(),
  /** The rider register. */
  birthDate: IsoDate.nullish(),
  vehicle: z.enum(['motorcycle', 'car', 'bicycle']).default('motorcycle'),
  vehicleYear: z.int().min(1980).max(2100).nullish(),
})
export type DriverInput = z.input<typeof DriverInput>

export const DriverRules = z.object({
  /** Riders on motorcycles need a permit. A fleet of cars switches this off. */
  permitNeeded: z.boolean(),
  /** Bags or boxes that actively keep food hot or cold, which lifts the 30 minute rule. */
  temperatureControlled: z.boolean().optional(),
  /** Riders on motorcycles or bicycles may not be made to ride at midday in summer. A fleet of cars switches this off. */
  middayBan: z.boolean().default(true),
})
export type DriverRules = z.infer<typeof DriverRules>

export const Driver = z.object({
  id: Id,
  name: z.string(),
  phone: z.string().nullable(),
  userId: Id.nullable(),
  plate: z.string().nullable(),
  expires: z.partialRecord(DriverDocument, IsoDate.nullable()),
  active: z.boolean(),
  expired: z.array(DriverDocument),
  expiringSoon: z.array(DriverDocument),
  /** Why no order may be given to this driver. */
  blocked: z
    .enum(['licence', 'registration', 'permit_missing', 'permit_expired', 'vehicle_permit'])
    .nullable(),
  /** Deliveries under way. */
  openDeliveries: z.int(),
  /** Cash the driver collected and has not handed in. */
  cashToHandInFils: z.int(),
  /** Change given to the driver from a drawer and not yet back. */
  floatFils: z.int(),
  payPerTripFils: z.int(),
  payPerHourFils: z.int(),
  onDutySince: IsoDateTime.nullable(),
  middayConsentOn: IsoDate.nullable(),
  birthDate: IsoDate.nullable(),
  vehicle: z.enum(['motorcycle', 'car', 'bicycle']),
  vehicleYear: z.int().nullable(),
  /** What in the register does not fit the local rider guideline. A warning: nobody is stopped. */
  warnings: z.array(z.enum(['rider_age', 'vehicle_age', 'no_certificate'])),
  /** Uniform, no backpack, no passenger and the vehicle system were not confirmed today. */
  kitCheckDue: z.boolean(),
})
export type Driver = z.infer<typeof Driver>

/** Each is confirmed by looking, before the rider goes out. */
export const KitCheckInput = z.object({
  uniform: z.literal(true),
  noBackpack: z.literal(true),
  noPassenger: z.literal(true),
  vehicleSystem: z.literal(true),
})
export type KitCheckInput = z.infer<typeof KitCheckInput>

export const DeliveryState = z.enum(['waiting', 'assigned', 'out', 'delivered', 'failed'])
export type DeliveryState = z.infer<typeof DeliveryState>

/** 'practice', or a company of the courier registry. */
export const CourierProvider = z.string().max(40)
export type CourierProvider = z.infer<typeof CourierProvider>

/** Which courier is called first: the lowest price, the shortest usual time, or the venue's own order. */
export const CourierRule = z.enum(['cheapest', 'fastest', 'preferred'])
export type CourierRule = z.infer<typeof CourierRule>

export const CourierOffer = z.object({
  courierId: Id,
  name: z.string(),
  /** Null with a reason why it cannot be called for this order. */
  feeFils: z.int().nullable(),
  etaMinutes: z.int().nullable(),
  reason: z.enum(['area', 'no_answer']).nullable(),
})
export type CourierOffer = z.infer<typeof CourierOffer>

export const CourierAccountInput = z.object({
  /** Words of the places it goes to. None: anywhere. */
  areas: z.array(z.string().trim().min(2).max(60)).max(50).default([]),
  /** How long it usually takes, as the venue has seen. */
  etaMinutes: z.int().min(5).max(240).nullable().default(null),
  priority: z.int().min(1).max(99).default(1),
  /** What the company asks for. A secret left empty stays. */
  fields: ConnectorValues.default({}),
  name: z.string().trim().min(1).max(60),
  provider: CourierProvider,
  /** Called by itself when no driver of our own is free. */
  auto: z.boolean().default(false),
  active: z.boolean().default(true),
})
export type CourierAccountInput = z.input<typeof CourierAccountInput>
export const CourierAccount = z.object({
  areas: z.array(z.string()),
  etaMinutes: z.int().nullable(),
  priority: z.int(),
  values: ConnectorValues,
  /** The secrets already saved, by name. */
  saved: z.array(z.string()),
  id: Id,
  name: z.string(),
  provider: CourierProvider,
  auto: z.boolean(),
  active: z.boolean(),
  /** False for the practice courier on a live system. */
  usable: z.boolean(),
})
export type CourierAccount = z.infer<typeof CourierAccount>

export const CourierJobState = z.enum([
  'booked',
  'rider_assigned',
  'picked_up',
  'delivered',
  'cancelled',
  'failed',
])
export type CourierJobState = z.infer<typeof CourierJobState>
export const CourierJob = z.object({
  courierId: Id,
  courierName: z.string(),
  /** The courier's own number for the booking. */
  reference: z.string(),
  state: CourierJobState,
  quotedFils: z.int(),
  costFils: z.int(),
  riderName: z.string().nullable(),
  riderPhone: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  trackingUrl: z.string().nullable(),
  proofReceivedBy: z.string().nullable(),
  proofAt: IsoDateTime.nullable(),
})
export type CourierJob = z.infer<typeof CourierJob>

export const CourierCost = z.object({
  orderId: Id,
  orderNumber: z.int(),
  businessDay: IsoDate,
  courierName: z.string(),
  reference: z.string(),
  /** Without VAT. */
  salesFils: z.int(),
  foodFils: z.int(),
  courierFils: z.int(),
  profitFils: z.int(),
  /** Some dishes have no full recipe, so the food cost is too low. */
  costIncomplete: z.boolean(),
  invoiceNumber: z.string().nullable(),
  invoicedFils: z.int().nullable(),
})
export type CourierCost = z.infer<typeof CourierCost>

export const CourierInvoiceInput = z.object({
  invoiceId: Id,
  number: z.string().trim().min(1).max(60),
  /** As they stand in the file: the booking's number and the amount in dirhams. */
  lines: z
    .array(z.object({ reference: z.string().trim().min(1).max(100), amount: z.string().max(20) }))
    .min(1)
    .max(2_000),
})
export type CourierInvoiceInput = z.input<typeof CourierInvoiceInput>
export const CourierInvoiceResult = z.object({
  matched: z.int(),
  differences: z.array(
    z.object({
      reference: z.string(),
      problem: z.enum(['unknown', 'amount', 'billed_before']),
      billedFils: z.int(),
      expectedFils: z.int().nullable(),
    }),
  ),
})
export type CourierInvoiceResult = z.infer<typeof CourierInvoiceResult>
export const DriverPay = z.object({
  driverId: Id,
  name: z.string(),
  /** Times out of the door. Orders taken together are one. */
  trips: z.int(),
  deliveries: z.int(),
  minutes: z.int(),
  tripFils: z.int(),
  hourFils: z.int(),
  totalFils: z.int(),
  /** Card tips guests added to this driver's deliveries. They are theirs, in full. */
  tipsFils: z.int(),
})
export type DriverPay = z.infer<typeof DriverPay>

export const Delivery = z.object({
  orderId: Id,
  orderNumber: z.int(),
  state: DeliveryState,
  driverId: Id.nullable(),
  driverName: z.string().nullable(),
  customerName: z.string().nullable(),
  phone: z.string().nullable(),
  address: z.string(),
  /** Still to be collected at the door. */
  toCollectFils: z.int(),
  /** Collected and not yet handed in. */
  cashHeldFils: z.int(),
  foodReady: z.boolean(),
  /** Why it could not be delivered, while it stands as failed. */
  reason: z.string().nullable(),
  dueAt: IsoDateTime.nullable(),
  assignedAt: IsoDateTime.nullable(),
  outAt: IsoDateTime.nullable(),
  /** Out longer than food safety allows without temperature control. */
  overTime: z.boolean().optional(),
  deliveredAt: IsoDateTime.nullable(),
  /** Where the guest follows it: a whole address that opens outside the venue. */
  trackingUrl: z.string().nullable(),
  /** The other company's rider who has it, when not a driver of our own. */
  courier: CourierJob.nullable(),
  /** Who took it at the door, and the picture of it left there. */
  proofName: z.string().nullable(),
  proofFileId: Id.nullable(),
})
export type Delivery = z.infer<typeof Delivery>

export const DeliveryBoard = z.object({
  /** A delivery is not done without a name or a picture. */
  proofRequired: z.boolean(),
  deliveries: z.array(Delivery),
  drivers: z.array(Driver),
  /** Road rules for delivery riders in this emirate today. */
  roadNotices: z.array(z.enum(['fast_lane', 'fast_roads'])),
  /** The driver the person looking is, when they are one. */
  me: Id.nullable(),
})
export type DeliveryBoard = z.infer<typeof DeliveryBoard>

export const Tracking = z.object({
  restaurant: z.string(),
  orderNumber: z.int(),
  state: DeliveryState,
  driverName: z.string().nullable(),
  driverPhone: z.string().nullable(),
  outAt: IsoDateTime.nullable(),
  deliveredAt: IsoDateTime.nullable(),
})
export type Tracking = z.infer<typeof Tracking>

const branch = { scope: 'branch' } as const
const work = { ...branch, access: 'channels.work_orders' } as const
const manage = { ...branch, access: 'channels.manage' } as const
const view = { ...branch, access: 'channels.view' } as const
const money = { access: 'channels.money', only: 'cloud' } as const
const OrderResult = z.object({ order: AppOrder })

export const ComplaintState = z.enum(['open', 'sent', 'won', 'lost'])
export type ComplaintState = z.infer<typeof ComplaintState>
export const ComplaintInput = z.object({
  appId: Id,
  /** The number on the app's tablet. */
  code: z.string().trim().min(1).max(40),
  what: z.string().trim().min(3).max(500),
  amountFils: z.int().min(0).max(100_000_000),
  fileId: Id.nullable(),
  state: ComplaintState,
})
export const Complaint = ComplaintInput.extend({
  id: Id,
  appName: z.string(),
  loggedBy: z.string(),
  loggedAt: IsoDateTime,
})
export type Complaint = z.infer<typeof Complaint>

export const channelsApi = {
  complaints: endpoint({
    method: 'GET',
    path: '/channels/complaints',
    summary: 'Complaints about app orders',
    ...branch,
    access: 'channels.work_orders',
    response: z.array(Complaint),
  }),
  saveComplaint: endpoint({
    method: 'PUT',
    path: '/channels/complaints/:id',
    summary: 'Log a complaint, or say how it went',
    ...branch,
    access: 'channels.work_orders',
    params: IdParams,
    body: ComplaintInput,
    response: Ok,
  }),
  apps: endpoint({
    method: 'GET',
    path: '/channels/apps',
    summary: 'The delivery apps of this branch',
    ...view,
    response: z.object({
      apps: z.array(DeliveryAppAccount),
      companies: z.array(ConnectorInfo),
      kinds: z.array(AppKind),
      testAllowed: z.boolean(),
    }),
  }),
  saveApp: endpoint({
    method: 'PUT',
    path: '/channels/apps/:id',
    summary: 'Add or change a delivery app of this branch',
    ...manage,
    params: IdParams,
    body: AppInput,
    response: Ok,
  }),
  newWebhookSecret: endpoint({
    method: 'POST',
    path: '/channels/apps/:id/secret',
    summary: 'Make a new signing secret for the orders an app sends',
    ...manage,
    secret: true,
    params: IdParams,
    response: z.object({ secret: z.string() }),
  }),
  setStore: endpoint({
    method: 'PUT',
    path: '/channels/apps/:id/store',
    summary: 'Open, slow down or close the branch on an app',
    ...work,
    params: IdParams,
    body: z.object({ state: StoreState, busyMinutes: z.int().min(5).max(120).nullish() }),
    response: Ok,
  }),
  menu: endpoint({
    method: 'GET',
    path: '/channels/apps/:id/menu',
    summary: 'The menu as it stands on one app',
    ...view,
    params: IdParams,
    response: AppMenu,
  }),
  setMenuItem: endpoint({
    method: 'PUT',
    path: '/channels/apps/:id/menu/:itemId',
    summary: 'Leave an item off an app, or give it its own price there',
    ...manage,
    params: z.object({ id: Id, itemId: Id }),
    body: z.object({ leftOut: z.boolean(), priceFils: z.int().min(1).max(100_000_000).nullable() }),
    response: Ok,
  }),
  sendMenu: endpoint({
    method: 'POST',
    path: '/channels/apps/:id/send-menu',
    summary: 'Send the menu with prices and pictures to an app',
    ...manage,
    params: IdParams,
    response: Ok,
  }),
  match: endpoint({
    method: 'PUT',
    path: '/channels/apps/:id/match',
    summary: 'Say which dish an item of the app is',
    ...work,
    params: IdParams,
    body: z.object({ externalId: z.string().min(1).max(120), menuItemId: Id }),
    response: Ok,
  }),
  testOrder: endpoint({
    method: 'POST',
    path: '/channels/apps/:id/test-order',
    summary: 'Have the pretend app send an order',
    ...manage,
    params: IdParams,
    response: Ok,
  }),

  queue: endpoint({
    method: 'GET',
    path: '/channels/orders',
    summary: 'Orders from delivery apps: waiting, being made, and lately finished',
    ...view,
    response: OrderQueue,
  }),
  typeOrder: endpoint({
    method: 'POST',
    path: '/channels/orders',
    summary: 'Type in an order from an app and send it to the kitchen',
    ...work,
    body: TypedOrderInput,
    response: OrderResult,
  }),
  accept: endpoint({
    method: 'POST',
    path: '/channels/orders/:id/accept',
    summary: 'Accept an order and send it to the kitchen',
    ...work,
    params: IdParams,
    body: z
      .object({
        allergyRead: z.boolean().default(false),
        address: z.string().trim().min(5).max(300).optional(),
      })
      .default({ allergyRead: false }),
    response: OrderResult,
  }),
  reject: endpoint({
    method: 'POST',
    path: '/channels/orders/:id/reject',
    summary: 'Refuse an order',
    ...work,
    params: IdParams,
    body: z.object({ reason: z.enum(['sold_out', 'too_busy', 'closed', 'other']) }),
    response: OrderResult,
  }),
  ready: endpoint({
    method: 'POST',
    path: '/channels/orders/:id/ready',
    summary: 'Tell the app the food is ready',
    ...work,
    params: IdParams,
    response: OrderResult,
  }),
  handOver: endpoint({
    method: 'POST',
    path: '/channels/orders/:id/handed-over',
    summary: 'The rider took the order',
    ...work,
    params: IdParams,
    response: OrderResult,
  }),
  cancel: endpoint({
    method: 'POST',
    path: '/channels/orders/:id/cancel',
    summary: 'The app cancelled an order that was typed in',
    ...work,
    approval: true,
    params: IdParams,
    /** The reason is needed once the sale is written: taking it back is a refund. */
    body: z.object({ made: z.boolean(), reason: z.string().trim().min(2).max(200).optional() }),
    response: OrderResult,
  }),

  accounts: endpoint({
    method: 'GET',
    path: '/channels/accounts',
    summary: 'Every delivery app of the company, for payouts',
    ...money,
    response: z.array(
      z.object({
        id: Id,
        branchName: z.string(),
        app: DeliveryAppKey,
        name: z.string(),
        columns: z.partialRecord(StatementColumn, z.string()),
      }),
    ),
  }),
  statements: endpoint({
    method: 'GET',
    path: '/channels/statements',
    summary: 'Payout statements that were read',
    ...money,
    response: z.array(Statement),
  }),
  readStatement: endpoint({
    method: 'POST',
    path: '/channels/statements',
    summary: 'Read a payout statement and compare it with our own orders',
    ...money,
    wholeCompany: true,
    body: StatementInput,
    response: StatementDetail,
  }),
  statement: endpoint({
    method: 'GET',
    path: '/channels/statements/:id',
    summary: 'One statement with everything that does not match',
    ...money,
    params: IdParams,
    response: StatementDetail,
  }),
  removeStatement: endpoint({
    method: 'DELETE',
    path: '/channels/statements/:id',
    summary: 'Forget a statement that was read and not yet booked',
    ...money,
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  bookStatement: endpoint({
    method: 'POST',
    path: '/channels/statements/:id/book',
    summary: 'Enter the payout into the books',
    ...money,
    wholeCompany: true,
    params: IdParams,
    response: StatementDetail,
  }),
  acceptDifference: endpoint({
    method: 'POST',
    path: '/channels/differences/:id/accept',
    summary: 'Agree to a deduction and book it as a cost',
    ...money,
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  reverseSale: endpoint({
    method: 'POST',
    path: '/channels/differences/:id/reverse',
    summary: 'Agree to a full refund: reverse the sale with a credit note',
    ...branch,
    access: 'channels.money',
    params: IdParams,
    response: Ok,
  }),
  adSpend: endpoint({
    method: 'GET',
    path: '/channels/ads',
    summary: 'Advertising bought from delivery apps',
    access: 'channels.money',
    only: 'cloud',
    scope: 'branch',
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: z.array(AdSpend),
  }),
  addAdSpend: endpoint({
    method: 'PUT',
    path: '/channels/ads/:id',
    summary: 'Write down advertising bought from an app',
    access: 'channels.money',
    only: 'cloud',
    scope: 'branch',
    params: IdParams,
    body: AdSpendInput,
    response: Ok,
  }),
  reverseAdSpend: endpoint({
    method: 'POST',
    path: '/channels/ads/:id/reverse',
    summary: 'Take back an advertising entry made by mistake',
    access: 'channels.money',
    only: 'cloud',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  profit: endpoint({
    method: 'GET',
    path: '/channels/profit',
    summary: 'What each delivery app leaves after commission, packaging and food',
    access: 'channels.money',
    only: 'cloud',
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: z.array(ProfitRow),
  }),

  dishProfit: endpoint({
    method: 'GET',
    path: '/channels/profit/dishes',
    summary: 'What each dish leaves on each delivery app',
    access: 'channels.money',
    only: 'cloud',
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: z.array(DishProfitRow),
  }),

  deliveries: endpoint({
    method: 'GET',
    path: '/channels/deliveries',
    summary: 'Orders to deliver and who has them',
    ...branch,
    access: 'channels.deliveries',
    response: DeliveryBoard,
  }),
  assign: endpoint({
    method: 'PUT',
    path: '/channels/deliveries/:id/driver',
    summary: 'Give an order with an address to a driver',
    ...branch,
    access: 'channels.dispatch',
    params: IdParams,
    body: z.object({ driverId: Id.nullable() }),
    response: Ok,
  }),
  deliveryState: endpoint({
    method: 'POST',
    path: '/channels/deliveries/:id/state',
    summary: 'The driver left, delivered, or could not deliver',
    ...branch,
    access: 'channels.deliveries',
    params: IdParams,
    body: z.object({
      state: z.enum(['out', 'delivered', 'failed']),
      reason: OptionalText,
      proofName: OptionalText,
      proofFileId: Id.nullish(),
      /** Leave although the kitchen has not finished: said on purpose, after being warned. */
      anyway: z.boolean().optional(),
    }),
    response: Ok,
  }),
  courierCompanies: endpoint({
    method: 'GET',
    path: '/channels/courier-companies',
    summary: 'The courier companies that can be chosen, and what each asks for',
    ...branch,
    access: 'channels.manage',
    response: z.array(ConnectorInfo),
  }),
  couriers: endpoint({
    method: 'GET',
    path: '/channels/couriers',
    summary: 'Courier companies this branch can call',
    ...branch,
    access: 'channels.deliveries',
    response: z.array(CourierAccount),
  }),
  saveCourier: endpoint({
    method: 'PUT',
    path: '/channels/couriers/:id',
    summary: 'Add or change a courier company',
    ...branch,
    access: 'channels.manage',
    params: IdParams,
    body: CourierAccountInput,
    response: Ok,
  }),
  courierQuote: endpoint({
    method: 'POST',
    path: '/channels/deliveries/:id/courier-quote',
    summary: 'Ask a courier what an order would cost',
    ...branch,
    access: 'channels.dispatch',
    params: IdParams,
    body: z.object({ courierId: Id }),
    response: z.object({ feeFils: z.int(), etaMinutes: z.int() }),
  }),
  courierOffers: endpoint({
    method: 'POST',
    path: '/channels/deliveries/:id/courier-offers',
    summary: 'Compare the couriers for one order, best first',
    ...branch,
    access: 'channels.dispatch',
    params: IdParams,
    response: z.object({ rule: CourierRule, offers: z.array(CourierOffer) }),
  }),
  bookBestCourier: endpoint({
    method: 'POST',
    path: '/channels/deliveries/:id/courier/best',
    summary: 'Book by the rule, trying the next courier when one refuses',
    ...branch,
    access: 'channels.dispatch',
    params: IdParams,
    /** The most the person who pressed the button saw. A dearer one is not booked without them. */
    body: z.object({ upToFils: z.int().min(0) }),
    response: z.object({ courierName: z.string(), feeFils: z.int() }),
  }),
  saveCourierRule: endpoint({
    method: 'PUT',
    path: '/channels/courier-rule',
    summary: 'Which courier is called first',
    ...branch,
    access: 'channels.manage',
    body: z.object({ rule: CourierRule }),
    response: Ok,
  }),
  courierRule: endpoint({
    method: 'GET',
    path: '/channels/courier-rule',
    summary: 'Which courier is called first',
    ...branch,
    access: 'channels.deliveries',
    response: z.object({ rule: CourierRule }),
  }),
  bookCourier: endpoint({
    method: 'POST',
    path: '/channels/deliveries/:id/courier',
    summary: 'Book a rider at the price shown',
    ...branch,
    access: 'channels.dispatch',
    params: IdParams,
    body: z.object({ courierId: Id, feeFils: z.int().min(0) }),
    response: Ok,
  }),
  cancelCourier: endpoint({
    method: 'POST',
    path: '/channels/deliveries/:id/courier/cancel',
    summary: 'Cancel the rider before the food is picked up',
    ...branch,
    access: 'channels.dispatch',
    params: IdParams,
    response: Ok,
  }),
  courierCosts: endpoint({
    method: 'GET',
    path: '/channels/courier-costs',
    summary: 'What each delivery by a courier cost and earned',
    ...branch,
    access: 'channels.money',
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: z.array(CourierCost),
  }),
  checkCourierInvoice: endpoint({
    method: 'POST',
    path: '/channels/couriers/:id/invoices',
    summary: 'Compare a courier invoice with what was booked',
    ...branch,
    access: 'channels.money',
    params: IdParams,
    body: CourierInvoiceInput,
    response: CourierInvoiceResult,
  }),
  handInCash: endpoint({
    method: 'POST',
    path: '/channels/drivers/:id/cash',
    summary: 'Take the cash a driver collected',
    ...branch,
    access: 'channels.dispatch',
    params: IdParams,
    body: z.object({ countedFils: z.int().min(0), orderIds: z.array(Id).max(200) }),
    response: z.object({ expectedFils: z.int(), differenceFils: z.int() }),
  }),
  leave: endpoint({
    method: 'POST',
    path: '/channels/drivers/:id/leave',
    summary: 'The driver leaves with these orders together',
    ...branch,
    access: 'channels.deliveries',
    params: IdParams,
    body: z.object({ orderIds: z.array(Id).min(1).max(30), anyway: z.boolean().optional() }),
    response: Ok,
  }),
  duty: endpoint({
    method: 'POST',
    path: '/channels/drivers/:id/duty',
    summary: 'A driver starts or ends work',
    ...branch,
    access: 'channels.deliveries',
    params: IdParams,
    body: z.object({ on: z.boolean() }),
    response: Ok,
  }),
  giveFloat: endpoint({
    method: 'POST',
    path: '/channels/drivers/:id/float',
    summary: 'Give a driver change from your drawer',
    ...branch,
    access: 'channels.dispatch',
    approval: true,
    params: IdParams,
    body: z.object({ amountFils: z.int().min(1).max(1_000_000) }),
    response: Ok,
  }),
  driverPay: endpoint({
    method: 'GET',
    path: '/channels/driver-pay',
    summary: 'What drivers earned for trips and hours',
    ...branch,
    access: 'channels.manage',
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: z.array(DriverPay),
  }),
  saveDriverSettings: endpoint({
    method: 'PUT',
    path: '/channels/driver-settings',
    summary: 'Whether a delivery needs proof',
    ...manage,
    body: z.object({ proofRequired: z.boolean() }),
    response: Ok,
  }),
  saveDriver: endpoint({
    method: 'PUT',
    path: '/channels/drivers/:id',
    summary: 'Add or change a driver',
    ...manage,
    params: IdParams,
    body: DriverInput,
    response: Ok,
  }),
  kitCheck: endpoint({
    method: 'POST',
    path: '/channels/drivers/:id/kit-check',
    summary: 'Confirm a rider’s uniform and that they carry no backpack or passenger',
    access: 'channels.dispatch',
    scope: 'branch',
    params: IdParams,
    body: KitCheckInput,
    response: Ok,
  }),
  driverRules: endpoint({
    method: 'GET',
    path: '/channels/driver-rules',
    summary: 'What a driver of this branch must have before being sent out',
    ...manage,
    response: DriverRules,
  }),
  saveDriverRules: endpoint({
    method: 'PUT',
    path: '/channels/driver-rules',
    summary: 'Say whether drivers of this branch need a rider permit',
    ...manage,
    body: DriverRules,
    response: Ok,
  }),
  driverUsers: endpoint({
    method: 'GET',
    path: '/channels/driver-users',
    summary: 'People who can be linked to a driver',
    ...manage,
    response: z.array(z.object({ id: Id, name: z.string() })),
  }),
  track: endpoint({
    method: 'GET',
    path: '/track/:token',
    summary: 'Where a guest’s delivery is',
    access: 'public',
    limit: { max: 120, minutes: 5 },
    params: z.object({ token: z.string().min(20).max(80) }),
    response: Tracking,
  }),
}
