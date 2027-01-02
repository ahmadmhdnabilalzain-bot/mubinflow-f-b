import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok, OptionalText } from '../shared/fields.ts'

/** Public contract of the nightlife module: endpoints, schemas and types. */

const Money = z.int().min(0).max(100_000_000)
const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const Count = z.int().min(1).max(10_000)
const Wristband = z.string().trim().min(1).max(20)
const Phone = OptionalText

export * from './cloak.ts'
export * from './tickets.ts'
export * from './valet.ts'

export const NightSettings = z.object({
  /** An open-price dish the cover charge and entry tickets are sold as. */
  entryItemId: Id.nullable().default(null),
  /** An open-price dish a minimum spend shortfall is charged as. */
  shortfallItemId: Id.nullable().default(null),
  shortfallRule: z.enum(['charge', 'waive']).default('charge'),
  /** What one manager may give away in one night, and how many drink tokens. */
  compLimitFils: Money.default(50_000),
  /** May entry credit pay for alcohol? Unanswered: not in Abu Dhabi, yes elsewhere. */
  creditForAlcohol: z.enum(['unasked', 'allow', 'block']).default('unasked'),
  tokenLimit: z.int().min(0).max(1000).default(20),
  /** A drink token is for one drink priced up to this, never a bottle. */
  tokenMaxFils: Money.default(10_000),
  /** Seats the shisha permit allows. Zero means no shisha sessions until it is entered. */
  shishaSeats: z.int().min(0).max(2000).default(0),
  /** Where the permit caps seats by zone of the smoking area. Empty: one cap for the branch. */
  shishaZones: z
    .array(z.object({ name: Name, seats: z.int().min(1).max(2000) }))
    .max(20)
    .default([]),
  coalEveryMinutes: z.int().min(5).max(120).default(20),
  sessionMinutes: z.int().min(15).max(600).default(90),
  /** Asked for the pipe when a session starts, and given back or kept when it ends. Zero: none is suggested. */
  shishaDepositFils: Money.default(0),
  bottleDays: z.int().min(1).max(365).default(30),
  /** Set menus sold as bottle service: a bottle with its mixers, in one tap at the bar and at VIP tables. */
  packageItemIds: z.array(Id).max(60).default([]),
  flavours: z.array(Name).max(100).default([]),
  /** Ras Al Khaimah only: the owner says the lower age of 18 applies. Uncertain in law. */
  rakAge18: z.boolean().default(false),
  /** The door must log which ID it saw before anyone new comes in. */
  requireId: z.boolean().default(false),
  /**
   * Whether the accountant claims VAT back on written-off walk-outs. The conditions are only known from secondary
   * sources, so off unless chosen.
   */
  walkOutVatRelief: z.boolean().default(false),
  /** People the licence allows inside at once. Zero: only each night's own number holds. */
  licensedInside: z.int().min(0).max(100_000).default(0),
  /** How long before the licence's last hour the floor is told to call last orders. 0: nobody is told. */
  lastCallMinutes: z.int().min(0).max(120).default(30),
  /** The taxi or driver service the venue calls for its guests. Empty: none is offered. */
  taxiPhone: z.string().trim().max(30).default(''),
  /** manual: staff run the pre-authorisation on their own terminal and type the approval code. */
  holdProvider: z.enum(['manual', 'test']).default('manual'),
})
export type NightSettings = z.infer<typeof NightSettings>

export const NightSettingsView = z.object({
  settings: NightSettings,
  /** The trading day it is now, which after midnight is still the night before. */
  businessDay: IsoDate,
  minAge: z.int().nullable(),
  /** Alcohol may never be sold in Sharjah. */
  dry: z.boolean(),
  testHoldAvailable: z.boolean(),
})
export type NightSettingsView = z.infer<typeof NightSettingsView>

export const EventInput = z.object({
  date: IsoDate,
  name: Name,
  nameAr: OptionalText,
  doorsAt: ClockTime,
  capacity: Count,
  /** A DJ, band or show: needs the entertainment permit. */
  entertainment: z.boolean(),
  /** A one-off event with its own permit. */
  special: z.boolean(),
  ticketed: z.boolean(),
  coverFils: Money,
  /** Of the cover charge, what each person may use for drinks. */
  creditFils: Money,
  /** DJ or performer fee, promotion and other costs, for the profit of the night. */
  feeFils: Money,
  promoFils: Money,
})
export type EventInput = z.infer<typeof EventInput>

export const PerformerInput = z.object({
  name: Name,
  nameAr: Name,
  passport: z.string().trim().min(4).max(30),
  nationality: Name,
  profession: Name,
})
export type PerformerInput = z.infer<typeof PerformerInput>

export const Performer = PerformerInput.omit({ passport: true }).extend({
  id: Id,
  /** The last characters of the passport number, for those who plan nights. */
  passportEnd: z.string(),
})
export type Performer = z.infer<typeof Performer>

export const Permit = z.object({
  title: z.object({ en: z.string(), ar: z.string() }),
  /** The permit's number, when one is written down. */
  number: z.string().nullable(),
  ready: z.boolean(),
  blocks: z.boolean(),
  applyBy: IsoDate,
})
export type Permit = z.infer<typeof Permit>

export const NightEvent = EventInput.extend({
  id: Id,
  nameAr: z.string().nullable(),
  status: z.enum(['draft', 'published', 'cancelled']),
  minAge: z.int().nullable(),
  /** People inside right now. */
  inside: z.int(),
  listed: z.int(),
})
export type NightEvent = z.infer<typeof NightEvent>

export const EventDetail = z.object({
  event: NightEvent,
  permits: z.array(Permit),
  performers: z.array(Performer),
  /** Publishing waits until the performers are on record. */
  performersNeeded: z.boolean(),
  /** The number of the ticketing or event permit, to show on the event. */
  permitNumber: z.string().nullable(),
})
export type EventDetail = z.infer<typeof EventDetail>

export const PromoterInput = z.object({
  id: Id.optional(),
  name: Name,
  kind: z.enum(['promoter', 'host']),
  /** Paid for each guest of their list who came. */
  perGuestFils: Money,
  /** Share of what their VIP tables spent, in basis points. */
  spendBp: z.int().min(0).max(10_000),
  active: z.boolean(),
})
export type PromoterInput = z.infer<typeof PromoterInput>
export const Promoter = PromoterInput.extend({ id: Id })
export type Promoter = z.infer<typeof Promoter>

export const EntryInput = z.object({
  kind: z.enum(['guest', 'ticket']),
  name: Name,
  phone: Phone,
  plusOnes: z.int().min(0).max(50),
  promoterId: Id.nullish(),
  /** After this time they no longer get in as listed guests. */
  cutoffAt: IsoDateTime.nullish(),
  note: OptionalText,
  /** Free entry as a listed guest, or the cover charge at the door. */
  paysCover: z.boolean().default(false),
})
export type EntryInput = z.input<typeof EntryInput>

export const ListEntry = z.object({
  id: Id,
  kind: z.enum(['guest', 'ticket']),
  name: z.string(),
  phone: z.string().nullable(),
  plusOnes: z.int(),
  promoter: z.string().nullable(),
  cutoffAt: IsoDateTime.nullable(),
  late: z.boolean(),
  note: z.string().nullable(),
  paysCover: z.boolean(),
  /** For a ticket: whether it is paid, and the bill to take the money on. */
  paid: z.boolean(),
  checkId: Id.nullable(),
  arrived: z.int(),
  status: z.enum(['listed', 'cancelled']),
})
export type ListEntry = z.infer<typeof ListEntry>

export const AdmitInput = z.object({
  /** Made by the door phone, so a double tap lets them in once. */
  admissionId: Id,
  entryId: Id.nullish(),
  people: z.int().min(1).max(50),
  wristband: Wristband.nullish(),
  /** They went out before and come back with the same wristband. */
  reentry: z.boolean().default(false),
  /** What ID was seen, when one was asked for. */
  idDocument: z.enum(['emirates_id', 'passport', 'driving_licence', 'gcc_id']).nullish(),
  /** Charge the cover for these people. */
  charge: z.boolean().default(true),
})
export type AdmitInput = z.input<typeof AdmitInput>

export const ExitInput = z.object({
  exitId: Id,
  people: z.int().min(1).max(50),
  wristband: Wristband.nullish(),
})

export const REFUSAL_REASONS_DOOR = [
  'under_age',
  'no_id',
  'intoxicated',
  'dress_code',
  'not_on_list',
  'capacity',
  'outside_hours',
  'behaviour',
] as const
export const DoorReason = z.enum(REFUSAL_REASONS_DOOR)
export type DoorReason = z.infer<typeof DoorReason>
export const RefuseInput = z.object({
  entryId: Id.nullish(),
  name: OptionalText,
  people: z.int().min(1).max(50),
  reason: DoorReason,
})

export const DoorBoard = z.object({
  /** Tonight's published event, by the business day. */
  event: NightEvent.nullable(),
  businessDay: IsoDate,
  entries: z.array(ListEntry),
  refused: z.int(),
  /** The most that may be inside: the night's number, or the licence's when that is lower. */
  allowed: z.int(),
  /** People on the bills still open, to hold beside what the door counted. */
  coversOnBills: z.int(),
  /** Cover and ticket bills still to be paid. */
  /** Abu Dhabi: guests in national dress are not admitted where alcohol is served. */
  noNationalDress: z.boolean(),
  unpaid: z.array(
    z.object({
      /** A cover of people already inside, not a ticket bought ahead. */ letIn: z.boolean(),
      checkId: Id,
      name: z.string(),
      amountFils: Money,
    }),
  ),
  minAge: z.int().nullable(),
})
export type DoorBoard = z.infer<typeof DoorBoard>

export const AdmitResult = z.object({
  inside: z.int(),
  capacity: z.int(),
  /** The cover bill to pay, when one was made. */
  checkId: Id.nullable(),
  creditFils: Money,
})

export const CreditLeft = z.object({ wristband: z.string(), leftFils: Money })

export const TablePrice = z.object({
  tableId: Id,
  minSpendFils: Money,
  perPerson: z.boolean(),
})
export type TablePrice = z.infer<typeof TablePrice>

export const VipBookingInput = z.object({
  eventId: Id,
  tableId: Id,
  name: Name,
  phone: Phone,
  covers: z.int().min(1).max(100),
  promoterId: Id.nullish(),
})
export type VipBookingInput = z.infer<typeof VipBookingInput>

export const VipTable = z.object({
  tableId: Id,
  name: z.string(),
  minSpendFils: Money,
  perPerson: z.boolean(),
  booking: z
    .object({
      id: Id,
      name: z.string(),
      phone: z.string().nullable(),
      covers: z.int(),
      promoter: z.string().nullable(),
      status: z.enum(['booked', 'seated', 'closed']),
      orderId: Id.nullable(),
      /** Taken for this booking, and what of it has not yet paid a bill or gone back. */
      depositFils: Money,
      depositLeftFils: Money,
      minSpendFils: Money,
      spentFils: Money,
      remainingFils: Money,
      shortfall: z.enum(['none', 'charged', 'waived']),
    })
    .nullable(),
})
export type VipTable = z.infer<typeof VipTable>
export const VipBoard = z.object({
  event: NightEvent.nullable(),
  tables: z.array(VipTable),
  rule: z.enum(['charge', 'waive']),
})
export type VipBoard = z.infer<typeof VipBoard>

/** What the order screen shows for a table with a minimum spend. Nothing when there is none. */
export const SpendMeter = z.object({ minSpendFils: Money, spentFils: Money, remainingFils: Money }).nullable()

/** The same at the till. mustSettle: no money is taken until it is charged or a manager lets it go. */
/** What staff have to do themselves on a card terminal that is not connected. */
export const TerminalTask = z.object({
  action: z.enum(['take', 'release']),
  name: z.string(),
  amountFils: Money,
  code: z.string(),
})
export type TerminalTask = z.infer<typeof TerminalTask>
/** One that is written down and waits for somebody to say it is done. */
export const PendingTerminalTask = TerminalTask.extend({ id: Id })
export type PendingTerminalTask = z.infer<typeof PendingTerminalTask>
const ByHand = z.object({ byHand: z.array(TerminalTask) })

/** An open tab as whoever closes a drawer has to see it. */
export const TillOpenTab = z.object({
  id: Id,
  name: z.string(),
  openFils: Money,
  holdFils: Money,
  codes: z.array(z.string()),
  /** Left from an earlier night: it has to be dealt with, not just seen. */
  lastNight: z.boolean(),
  keptReason: z.string().nullable(),
})
export type TillOpenTab = z.infer<typeof TillOpenTab>

export const TillMinimum = z
  .object({ minSpendFils: Money, spentFils: Money, remainingFils: Money, mustSettle: z.boolean() })
  .nullable()
export type TillMinimum = z.infer<typeof TillMinimum>
const Settle = z.object({
  action: z.enum(['charge', 'waive']),
  /** Why the minimum is let go. Needed to let it go. */
  reason: z.string().trim().min(1).max(200).optional(),
})

export const TabInput = z
  .object({
    name: OptionalText,
    tableId: Id.nullish(),
    /** How many sit at the table: needed where its minimum spend is per person. */
    covers: z.int().min(1).max(500).optional(),
    /** The guest's wristband: an ID seen at the door is then not asked again. */
    wristband: Wristband.nullish(),
    /** A card held for the tab. */
    card: z
      .object({
        amountFils: Money.min(100),
        approvalCode: OptionalText,
        sameCodeMeant: z.boolean().optional(),
      })
      .nullish(),
  })
  .refine((v) => v.name || v.tableId || v.wristband, { path: ['name'], message: 'tab_needs_name' })
export type TabInput = z.input<typeof TabInput>

export const Tab = z.object({
  id: Id,
  orderId: Id,
  name: z.string(),
  status: z.enum(['open', 'closed', 'walked_out']),
  tableNames: z.array(z.string()),
  totalFils: Money,
  openFils: Money,
  holdFils: Money,
  /** Each time the card was held, with the code the terminal gave for it. */
  holds: z.array(z.object({ ref: z.string(), amountFils: Money })),
  holdState: z.enum(['none', 'held', 'captured', 'released']),
  /** The code was typed in by hand: no machine has said the money is held. */
  holdUnconfirmed: z.boolean(),
  /** Spent more than the card holds. */
  overHold: z.boolean(),
  walkoutFils: Money,
  /** Paid before: a deposit for the table, used before the card when a party walks out. */
  depositFils: Money,
  openedAt: IsoDateTime,
})
export type Tab = z.infer<typeof Tab>

export const HoldChange = z.object({
  amountFils: Money.min(100),
  approvalCode: OptionalText,
  /** Staff say this code of the card terminal really is on another open tab too. */
  sameCodeMeant: z.boolean().optional(),
})
export const WalkOutInput = z.object({
  /** The code of the capture on a stand-alone terminal. */
  approvalCode: OptionalText,
})

export const CollectInput = z.object({ paymentId: Id, method: z.enum(['cash', 'card']) })

/** A written-off walk-out whose VAT may be claimed back once the conditions hold. */
export const ReliefItem = z.object({
  id: Id,
  name: z.string(),
  suppliedOn: IsoDate,
  amountFils: Money,
  vatFils: Money,
  /** The first day it may be claimed. */
  from: IsoDate,
  toldOn: IsoDate.nullable(),
  /** The date has come and the guest was told. */
  ready: z.boolean(),
})
export type ReliefItem = z.infer<typeof ReliefItem>

export const PackageInput = z.object({
  menuItemId: Id,
  /** The mixers and anything else the package lets the guest choose. */
  choices: z.array(z.object({ stepId: Id, menuItemId: Id })).max(40),
})
export type PackageInput = z.infer<typeof PackageInput>

export const BottleRun = z.object({
  id: Id,
  item: z.string(),
  itemAr: z.string().nullable(),
  /** The tables, or the name on the tab. */
  where: z.string(),
  state: z.enum(['waiting', 'taken', 'delivered']),
  /** The bottle has a barcode on the menu, so it is scanned when it is taken. */
  needsCode: z.boolean(),
  takenBy: z.string().nullable(),
})
export type BottleRun = z.infer<typeof BottleRun>
/** A bottle sold that is not on its table, or that left the bar and is no longer on the bill. */
export const MissingBottle = BottleRun.omit({ needsCode: true, id: true }).extend({ offBill: z.boolean() })

export const ShishaStart = z.object({
  label: Name,
  flavour: Name,
  seats: z.int().min(1).max(30),
  /** Which zone of the smoking area, where zones have their own caps. */
  zone: z.string().trim().max(60).nullish(),
  /** Everyone smoking was seen to be 18 or older. */
  ageChecked: z.boolean(),
  /** A deposit for the pipe, taken now. */
  deposit: z
    .object({ paymentId: Id, amountFils: Money.min(100), method: z.enum(['cash', 'card']) })
    .nullish(),
  /** The bill the pipe goes on. */
  orderId: Id.nullish(),
})
export const ShishaEnd = z.object({
  /** What happens to a held deposit. */
  deposit: z.enum(['return', 'keep']).optional(),
})
export type ShishaEnd = z.infer<typeof ShishaEnd>
export type ShishaStart = z.infer<typeof ShishaStart>

export const ShishaSession = z.object({
  id: Id,
  label: z.string(),
  flavour: z.string(),
  seats: z.int(),
  zone: z.string().nullable(),
  startedAt: IsoDateTime,
  endsBy: IsoDateTime,
  nextCoalAt: IsoDateTime,
  coalRounds: z.int(),
  /** Still held for this session. Zero when none. */
  depositFils: Money,
  orderId: Id.nullable(),
  orderNumber: z.int().nullable(),
  /** Whether the pipe is on that bill: a session with no bill or no shisha on it has not been charged. */
  billing: z.enum(['no_order', 'not_billed', 'billed', 'paid']),
  coalDue: z.boolean(),
  overTime: z.boolean(),
})
export type ShishaSession = z.infer<typeof ShishaSession>
export const ShishaBoard = z.object({
  sessions: z.array(ShishaSession),
  seatsUsed: z.int(),
  seatLimit: z.int(),
  flavours: z.array(z.string()),
  depositFils: Money,
  allowed: z.boolean(),
  reason: z.string().nullable(),
  zones: z.array(z.object({ name: z.string(), seats: z.int(), used: z.int() })),
})
export type ShishaBoard = z.infer<typeof ShishaBoard>

export const CloakInput = z.object({
  items: z.int().min(1).max(50),
  note: OptionalText,
  wristband: Wristband.nullish(),
  /** The hook or shelf they were put on. */
  place: z.string().trim().max(40).nullish(),
})
export const CloakTicket = z.object({
  id: Id,
  number: z.int(),
  businessDay: IsoDate,
  items: z.int(),
  note: z.string().nullable(),
  wristband: z.string().nullable(),
  place: z.string().nullable(),
  /** The guest's page for this ticket. */
  url: z.string(),
  outAt: IsoDateTime,
  returnedAt: IsoDateTime.nullable(),
})
export type CloakTicket = z.infer<typeof CloakTicket>

export const LostInput = z.object({ description: Name, place: OptionalText })
export const LostClose = z.object({ state: z.enum(['returned', 'discarded']), claimedBy: OptionalText })
export const LostItem = z.object({
  id: Id,
  description: z.string(),
  place: z.string().nullable(),
  foundAt: IsoDateTime,
  state: z.enum(['held', 'returned', 'discarded']),
  claimedBy: z.string().nullable(),
})
export type LostItem = z.infer<typeof LostItem>

export const BottleInput = z.object({
  guestName: Name,
  phone: Phone,
  itemName: Name,
  /** How much is left, in percent. */
  levelPct: z.int().min(5).max(100),
  place: OptionalText,
})
export const BottleClose = z.object({ state: z.enum(['returned', 'discarded']) })
export const Bottle = BottleInput.extend({
  id: Id,
  phone: z.string().nullable(),
  place: z.string().nullable(),
  storedAt: IsoDateTime,
  expiresOn: IsoDate,
  expired: z.boolean(),
  state: z.enum(['stored', 'returned', 'discarded']),
})
export type Bottle = z.infer<typeof Bottle>

export const CompInput = z.object({
  orderId: Id,
  lineId: Id,
  note: Name,
})
export const TokenIssue = z.object({ count: z.int().min(1).max(50), forName: OptionalText })
export const TokenRedeem = z.object({ orderId: Id, lineId: Id, code: z.string().trim().min(3).max(12) })
export const CompLeft = z.object({
  limitFils: Money,
  usedFils: Money,
  tokenLimit: z.int(),
  tokensUsed: z.int(),
})
export type CompLeft = z.infer<typeof CompLeft>

export const NightReport = z.object({
  /** Cover not yet paid for people who were let in. */
  unpaidCoverFils: Money,
  unpaidCoverPeople: z.int(),
  event: NightEvent,
  admitted: z.int(),
  refused: z.int(),
  /** Net sales of the business day, without VAT and municipality fee. */
  takingsFils: z.int(),
  coverFils: Money,
  feeFils: Money,
  promoFils: Money,
  commissionFils: Money,
  compFils: Money,
  walkoutFils: Money,
  /** Bottle service: how many were sold, how many reached their table, and the ones that did not. */
  bottles: z.object({ sold: z.int(), delivered: z.int(), missing: z.array(MissingBottle) }),
  /** Tabs of this night nobody has settled yet, with what their cards hold. */
  openTabs: z.array(
    z.object({ name: z.string(), openFils: Money, holdFils: Money, keptReason: z.string().nullable() }),
  ),
  /** Takings less fee, promotion and commission. The cost of drinks and food is not taken off. */
  profitFils: z.int(),
  promoters: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(['promoter', 'host']),
      /** People on their list, and how many of them came. */
      listed: z.int(),
      guests: z.int(),
      spendFils: Money,
      commissionFils: Money,
    }),
  ),
})
export type NightReport = z.infer<typeof NightReport>

/** Null where the licence names no last hour. */
export const LastCallBoard = z
  .object({
    state: z.enum(['serving', 'last_call', 'closed']),
    closesAt: z.string(),
    minutesLeft: z.int(),
    /** The bills to tell, once last orders have begun. */
    bills: z.array(z.object({ orderId: Id, where: z.string(), toldBy: z.string().nullable() })),
  })
  .nullable()
export type LastCallBoard = z.infer<typeof LastCallBoard>

const branch = { scope: 'branch' } as const
const manage = { access: 'nightlife.manage', ...branch } as const
const door = { access: 'nightlife.door', ...branch } as const
const floor = { access: 'nightlife.floor', ...branch } as const
const bar = { access: 'ordering.take_orders', ...branch } as const
const comp = { access: 'nightlife.comp', ...branch } as const

export const nightlifeApi = {
  settings: endpoint({
    method: 'GET',
    path: '/nightlife/settings',
    summary: 'How nights are run in this branch',
    access: 'session',
    ...branch,
    response: NightSettingsView,
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/nightlife/settings',
    summary: 'Change how nights are run',
    ...manage,
    body: NightSettings,
    response: Ok,
  }),

  events: endpoint({
    method: 'GET',
    path: '/nightlife/events',
    summary: 'Nights of this branch, newest first',
    access: 'session',
    ...branch,
    response: z.array(NightEvent),
  }),
  event: endpoint({
    method: 'GET',
    path: '/nightlife/events/:id',
    summary: 'One night with the permits it needs',
    access: 'session',
    ...branch,
    params: IdParams,
    response: EventDetail,
  }),
  addPerformer: endpoint({
    method: 'POST',
    path: '/nightlife/events/:id/performers',
    summary: 'Record a performer of a night',
    ...manage,
    params: IdParams,
    body: PerformerInput,
    response: Ok,
  }),
  removePerformer: endpoint({
    method: 'DELETE',
    path: '/nightlife/events/:id/performers/:performerId',
    summary: 'Take a performer off a night',
    ...manage,
    params: IdParams.extend({ performerId: Id }),
    response: Ok,
  }),
  createEvent: endpoint({
    method: 'POST',
    path: '/nightlife/events',
    summary: 'Plan a night',
    ...manage,
    body: EventInput,
    response: z.object({ id: Id }),
  }),
  updateEvent: endpoint({
    method: 'PATCH',
    path: '/nightlife/events/:id',
    summary: 'Change a night. A change of date, name or show takes it back to draft',
    ...manage,
    params: IdParams,
    body: EventInput,
    response: Ok,
  }),
  publishEvent: endpoint({
    method: 'POST',
    path: '/nightlife/events/:id/publish',
    summary: 'Publish a night. Refused while a permit is missing',
    ...manage,
    params: IdParams,
    response: Ok,
  }),
  cancelEvent: endpoint({
    method: 'POST',
    path: '/nightlife/events/:id/cancel',
    summary: 'Call a night off',
    ...manage,
    params: IdParams,
    response: Ok,
  }),

  promoters: endpoint({
    method: 'GET',
    path: '/nightlife/promoters',
    summary: 'Promoters and hosts',
    access: 'session',
    ...branch,
    response: z.array(Promoter),
  }),
  savePromoter: endpoint({
    method: 'POST',
    path: '/nightlife/promoters',
    summary: 'Add or change a promoter or host',
    ...manage,
    body: PromoterInput,
    response: z.object({ id: Id }),
  }),

  entries: endpoint({
    method: 'GET',
    path: '/nightlife/events/:id/list',
    summary: 'The guest list and tickets of a night',
    access: 'nightlife.door',
    ...branch,
    params: IdParams,
    response: z.array(ListEntry),
  }),
  addEntry: endpoint({
    method: 'POST',
    path: '/nightlife/events/:id/list',
    summary: 'Put a guest on the list or sell an entry ticket',
    access: 'nightlife.door',
    ...branch,
    params: IdParams,
    body: EntryInput,
    response: z.object({ id: Id, checkId: Id.nullable() }),
  }),
  cancelEntry: endpoint({
    method: 'POST',
    path: '/nightlife/entries/:id/cancel',
    summary: 'Take a guest off the list',
    access: 'nightlife.door',
    ...branch,
    approval: true,
    params: IdParams,
    response: Ok,
  }),

  doorBoard: endpoint({
    method: 'GET',
    path: '/nightlife/door',
    summary: 'Tonight at the door: list, people inside and bills to pay',
    ...door,
    response: DoorBoard,
  }),
  admit: endpoint({
    method: 'POST',
    path: '/nightlife/events/:id/admit',
    summary: 'Let people in',
    ...door,
    approval: true,
    params: IdParams,
    body: AdmitInput,
    response: AdmitResult,
  }),
  exit: endpoint({
    method: 'POST',
    path: '/nightlife/events/:id/exit',
    summary: 'People going out',
    ...door,
    params: IdParams,
    body: ExitInput,
    response: z.object({ inside: z.int() }),
  }),
  refuse: endpoint({
    method: 'POST',
    path: '/nightlife/events/:id/refuse',
    summary: 'Turn somebody away, with the reason',
    ...door,
    params: IdParams,
    body: RefuseInput,
    response: Ok,
  }),
  linkWristband: endpoint({
    method: 'POST',
    path: '/nightlife/orders/:id/wristband',
    summary: "Carry the door's ID check of a wristband onto a tab or table",
    ...bar,
    params: IdParams,
    body: z.object({ wristband: Wristband }),
    response: z.object({ checkedBy: z.string().nullable() }),
  }),
  credit: endpoint({
    method: 'GET',
    path: '/nightlife/credit',
    summary: 'What a wristband still has to spend on drinks tonight',
    ...bar,
    query: z.object({ wristband: Wristband }),
    response: CreditLeft,
  }),
  useCredit: endpoint({
    method: 'POST',
    path: '/nightlife/orders/:id/credit',
    summary: 'Use entry credit on a bill',
    ...bar,
    params: IdParams,
    body: z.object({ wristband: Wristband }),
    response: z.object({ usedFils: Money, leftFils: Money }),
  }),

  vipBoard: endpoint({
    method: 'GET',
    path: '/nightlife/vip',
    summary: "Tonight's VIP tables with their minimum spend and what is left",
    ...floor,
    query: z.object({ eventId: Id.optional() }),
    response: VipBoard,
  }),
  saveTablePrices: endpoint({
    method: 'PUT',
    path: '/nightlife/events/:id/tables',
    summary: 'The minimum spend of each VIP table on one night',
    ...manage,
    params: IdParams,
    body: z.object({ prices: z.array(TablePrice).max(300) }),
    response: Ok,
  }),
  bookTable: endpoint({
    method: 'POST',
    path: '/nightlife/bookings',
    summary: 'Keep a VIP table for a party',
    ...floor,
    body: VipBookingInput,
    response: z.object({ id: Id }),
  }),
  seatBooking: endpoint({
    method: 'POST',
    path: '/nightlife/bookings/:id/seat',
    summary: 'The party sits down: opens their order',
    ...floor,
    params: IdParams,
    response: z.object({ orderId: Id }),
  }),
  cancelBooking: endpoint({
    method: 'POST',
    path: '/nightlife/bookings/:id/cancel',
    summary: 'The party is not coming',
    ...floor,
    params: IdParams,
    response: Ok,
  }),
  bookingDeposit: endpoint({
    method: 'POST',
    path: '/nightlife/bookings/:id/deposit',
    summary: 'Take a deposit for a VIP table',
    ...floor,
    params: IdParams,
    body: z.object({
      paymentId: Id,
      method: z.enum(['cash', 'card', 'bank_transfer']),
      amountFils: Money.min(100),
    }),
    response: Ok,
  }),
  shortfall: endpoint({
    method: 'POST',
    path: '/nightlife/bookings/:id/shortfall',
    summary: 'Charge what is missing to the minimum, or let it go with a manager',
    ...floor,
    approval: true,
    params: IdParams,
    body: Settle,
    response: z.object({ remainingFils: Money }),
  }),
  // Under /payments: a booking can agree to a minimum where the nightlife add-on is not bought.
  tillMinimum: endpoint({
    method: 'GET',
    path: '/payments/orders/:id/minimum',
    summary: 'Whether a bill is short of its minimum spend',
    access: 'payments.take',
    ...branch,
    params: IdParams,
    response: TillMinimum,
  }),
  tillShortfall: endpoint({
    method: 'POST',
    path: '/payments/orders/:id/shortfall',
    summary: 'Charge what is missing to the minimum at the till, or let it go with a manager',
    access: 'payments.take',
    ...branch,
    approval: true,
    params: IdParams,
    body: Settle,
    response: z.object({ remainingFils: Money }),
  }),
  spendMeter: endpoint({
    method: 'GET',
    path: '/nightlife/orders/:id/spend',
    summary: 'How much of a minimum spend an order still lacks',
    ...bar,
    params: IdParams,
    response: SpendMeter,
  }),

  lastCall: endpoint({
    method: 'GET',
    path: '/nightlife/last-call',
    summary: 'How long the bar may still serve, and who is still to be told',
    ...bar,
    response: LastCallBoard,
  }),
  lastCallTold: endpoint({
    method: 'POST',
    path: '/nightlife/last-call/:id/told',
    summary: 'Say that a table was told about last orders',
    ...bar,
    params: IdParams,
    response: Ok,
  }),
  tabs: endpoint({
    method: 'GET',
    path: '/nightlife/tabs',
    summary: 'Open bar tabs and walk-outs',
    ...bar,
    response: z.array(Tab),
  }),
  openTab: endpoint({
    method: 'POST',
    path: '/nightlife/tabs',
    summary: 'Open a tab by name, card or table',
    ...bar,
    body: TabInput,
    response: z.object({ id: Id, orderId: Id }),
  }),
  moveTab: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/table',
    summary: 'Move a tab to a table',
    ...bar,
    params: IdParams,
    /** How many are sitting down: asked where the table's minimum is for each guest. */
    body: z.object({ tableId: Id, covers: z.int().min(1).max(500).optional() }),
    response: Ok,
  }),
  addDrink: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/drinks',
    summary: 'Add one drink to a tab and send it to the bar',
    ...bar,
    params: IdParams,
    body: z.object({ menuItemId: Id }),
    response: Ok,
  }),
  repeatRound: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/repeat',
    summary: 'The same again, sent to the bar',
    ...bar,
    params: IdParams,
    response: Ok,
  }),
  topUpHold: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/hold',
    summary: 'Hold a card, or hold more on it',
    ...bar,
    params: IdParams,
    body: HoldChange,
    response: Ok,
  }),
  releaseHold: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/release',
    summary: 'Give the held card back after the tab was paid another way',
    ...bar,
    params: IdParams,
    response: ByHand,
  }),
  closeTab: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/close',
    summary: 'Close a tab nothing was served on',
    ...bar,
    params: IdParams,
    response: ByHand,
  }),
  // Under /payments: these are read at the till, by whoever takes money.
  tillOpenTabs: endpoint({
    method: 'GET',
    path: '/payments/open-tabs',
    summary: 'Tabs still open, with what they owe and what their cards hold',
    access: 'payments.take',
    ...branch,
    response: z.array(TillOpenTab),
  }),
  terminalTasks: endpoint({
    method: 'GET',
    path: '/payments/terminal-tasks',
    summary: 'What is still to be taken or released on the card terminal',
    ...bar,
    response: z.array(PendingTerminalTask),
  }),
  terminalTaskDone: endpoint({
    method: 'POST',
    path: '/payments/terminal-tasks/:id/done',
    summary: 'Say that it was done on the card terminal',
    ...bar,
    params: IdParams,
    response: Ok,
  }),
  keepTab: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/keep',
    summary: 'Carry an open tab past closing, saying why',
    ...manage,
    approval: true,
    params: IdParams,
    body: z.object({ reason: z.string().trim().min(1).max(200) }),
    response: Ok,
  }),
  writeOffTab: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/give-up',
    summary: 'Invoice an open tab nobody will pay and write it off, saying why',
    ...manage,
    approval: true,
    params: IdParams,
    body: z.object({ reason: z.string().trim().min(1).max(200) }),
    response: ByHand,
  }),
  walkOut: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/walkout',
    summary: 'The guest left without paying: invoice in full, take what the card holds, the rest is owed',
    ...manage,
    access: 'nightlife.floor',
    approval: true,
    params: IdParams,
    body: WalkOutInput,
    response: ByHand.extend({ capturedFils: Money, outstandingFils: Money }),
  }),
  collectDebt: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/collect',
    summary: 'The guest paid what a walk-out left owing',
    access: 'payments.take',
    ...branch,
    params: IdParams,
    body: CollectInput,
    response: Ok,
  }),
  vatRelief: endpoint({
    method: 'GET',
    path: '/nightlife/vat-relief',
    summary: 'Written-off walk-outs whose VAT may be claimed back',
    access: 'nightlife.reports',
    ...branch,
    response: z.array(ReliefItem),
  }),
  debtorTold: endpoint({
    method: 'POST',
    path: '/nightlife/vat-relief/:id/told',
    summary: 'The guest was told what was written off',
    ...manage,
    params: IdParams,
    response: Ok,
  }),
  writeOff: endpoint({
    method: 'POST',
    path: '/nightlife/tabs/:id/write-off',
    summary: 'Give up on what a walk-out owes and book the loss',
    ...manage,
    params: IdParams,
    response: Ok,
  }),

  shishaBoard: endpoint({
    method: 'GET',
    path: '/nightlife/shisha',
    summary: 'Running shisha sessions and coal rounds due',
    ...floor,
    response: ShishaBoard,
  }),
  startShisha: endpoint({
    method: 'POST',
    path: '/nightlife/shisha',
    summary: 'Start a shisha session',
    ...floor,
    body: ShishaStart,
    response: z.object({ id: Id }),
  }),
  shishaOrder: endpoint({
    method: 'POST',
    path: '/nightlife/shisha/:id/order',
    summary: 'Say which bill a session goes on',
    ...floor,
    params: IdParams,
    body: z.object({ orderId: Id }),
    response: Ok,
  }),
  coalDone: endpoint({
    method: 'POST',
    path: '/nightlife/shisha/:id/coal',
    summary: 'Fresh coal was brought',
    ...floor,
    params: IdParams,
    response: Ok,
  }),
  endShisha: endpoint({
    method: 'POST',
    path: '/nightlife/shisha/:id/end',
    summary: 'The session is over. A held deposit is given back or kept',
    ...floor,
    approval: true,
    params: IdParams,
    body: ShishaEnd,
    response: Ok,
  }),

  cloak: endpoint({
    method: 'GET',
    path: '/nightlife/cloakroom',
    summary: "Tonight's cloakroom tickets and what is still hanging",
    ...floor,
    response: z.array(CloakTicket),
  }),
  takeCoat: endpoint({
    method: 'POST',
    path: '/nightlife/cloakroom',
    summary: 'Take things in and give a ticket number',
    ...floor,
    body: CloakInput,
    response: CloakTicket,
  }),
  returnCoat: endpoint({
    method: 'POST',
    path: '/nightlife/cloakroom/:id/return',
    summary: 'The things were handed back',
    ...floor,
    params: IdParams,
    response: Ok,
  }),
  lost: endpoint({
    method: 'GET',
    path: '/nightlife/lost',
    summary: 'Lost property',
    ...floor,
    response: z.array(LostItem),
  }),
  found: endpoint({
    method: 'POST',
    path: '/nightlife/lost',
    summary: 'Something was found',
    ...floor,
    body: LostInput,
    response: Ok,
  }),
  closeLost: endpoint({
    method: 'POST',
    path: '/nightlife/lost/:id/close',
    summary: 'Returned or thrown away',
    ...floor,
    params: IdParams,
    body: LostClose,
    response: Ok,
  }),
  bottles: endpoint({
    method: 'GET',
    path: '/nightlife/bottles',
    summary: 'Bottles kept for guests',
    ...floor,
    response: z.array(Bottle),
  }),
  storeBottle: endpoint({
    method: 'POST',
    path: '/nightlife/bottles',
    summary: "Keep a guest's unfinished bottle",
    ...floor,
    body: BottleInput,
    response: Ok,
  }),
  closeBottle: endpoint({
    method: 'POST',
    path: '/nightlife/bottles/:id/close',
    summary: 'The bottle was given back or thrown away',
    ...floor,
    params: IdParams,
    body: BottleClose,
    response: Ok,
  }),

  sellPackage: endpoint({
    method: 'POST',
    path: '/nightlife/orders/:id/package',
    summary: 'Add a bottle package with its mixers to a tab or table and send it',
    ...bar,
    params: IdParams,
    body: PackageInput,
    response: Ok,
  }),

  bottleRuns: endpoint({
    method: 'GET',
    path: '/nightlife/bottle-runs',
    summary: 'Bottles sold that are not on their table yet',
    ...bar,
    response: z.array(BottleRun),
  }),
  takeBottle: endpoint({
    method: 'POST',
    path: '/nightlife/bottle-runs/:id/take',
    summary: 'Take a bottle from the bar, scanning it',
    ...bar,
    params: IdParams,
    body: z.object({ code: z.string().trim().max(60).optional() }),
    response: Ok,
  }),
  deliverBottle: endpoint({
    method: 'POST',
    path: '/nightlife/bottle-runs/:id/deliver',
    summary: 'Say a bottle is on its table',
    ...bar,
    params: IdParams,
    response: Ok,
  }),

  compLeft: endpoint({
    method: 'GET',
    path: '/nightlife/comps',
    summary: 'What is left of my limit tonight',
    ...comp,
    response: CompLeft,
  }),
  giveComp: endpoint({
    method: 'POST',
    path: '/nightlife/comps',
    summary: 'Make one dish or drink on a bill free',
    ...comp,
    body: CompInput,
    response: Ok,
  }),
  issueTokens: endpoint({
    method: 'POST',
    path: '/nightlife/tokens',
    summary: 'Make drink tokens to hand out',
    ...comp,
    body: TokenIssue,
    response: z.object({ codes: z.array(z.string()) }),
  }),
  redeemToken: endpoint({
    method: 'POST',
    path: '/nightlife/tokens/redeem',
    summary: 'Use a drink token on a drink',
    ...bar,
    body: TokenRedeem,
    response: Ok,
  }),

  report: endpoint({
    method: 'GET',
    path: '/nightlife/events/:id/report',
    summary: 'Takings, costs and commissions of a night',
    access: 'nightlife.reports',
    ...branch,
    params: IdParams,
    response: NightReport,
  }),
}
