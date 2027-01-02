import { z } from 'zod'
import { PlanTable, Room, VenuePicture } from '../floor/index.ts'
import { GuestLineInput, GuestMenu } from '../ordering/guest.ts'
import { ConnectorInfo } from '../shared/connectors.ts'
import { endpoint } from '../shared/endpoint.ts'
import {
  GuestBrand,
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  Language,
  Name,
  Ok,
  PositiveFils,
} from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'
import { WalletLinks } from '../shared/wallet.ts'
import { briefingApi } from './briefing.ts'

/** Public contract of the reservations module: endpoints, schemas and types. */

export const ReservationStatus = z.enum([
  /** On the waiting list. */
  'waiting',
  /** On the waiting list, told that the table is ready. */
  'ready',
  'booked',
  /** At the door. */
  'arrived',
  'seated',
  'left',
  'cancelled',
  'no_show',
])
export type ReservationStatus = z.infer<typeof ReservationStatus>
export const ReservationSource = z.enum(['staff', 'phone', 'whatsapp', 'web', 'walk_in', 'partner'])
export type ReservationSource = z.infer<typeof ReservationSource>
export const Occasion = z.enum(['birthday', 'anniversary', 'business', 'other'])
export type Occasion = z.infer<typeof Occasion>
export const SeatingWish = z.enum(['any', 'indoor', 'outdoor'])
export type SeatingWish = z.infer<typeof SeatingWish>

/** What somebody in the party needs, beside high chairs, which are counted. */
export const GuestNeed = z.enum(['step_free', 'quiet', 'prayer_room'])
export type GuestNeed = z.infer<typeof GuestNeed>

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time such as 19:30')
const Party = z.int().min(1).max(500)
const Minutes = z.int().min(15).max(720)
/** Digits with an optional leading plus. Spaces and dashes are dropped. */
export const Phone = z
  .string()
  .transform((s) => s.replace(/[\s\-().]/g, ''))
  .pipe(z.string().regex(/^\+?\d{7,15}$/, 'A phone number'))

/**
 * When tables can be booked. Times are UAE time. "to" is the last time a party can arrive;
 * a "to" before "from" runs past midnight, and the same "from" and "to" is one sitting, such as iftar.
 */
export const MealPeriod = z.object({
  name: Name,
  nameAr: z.string().trim().max(120).default(''),
  /** 0 is Sunday. Empty means every day. */
  days: z.array(z.int().min(0).max(6)).default([]),
  from: Hhmm,
  to: Hhmm,
  /** Every table of this sitting is kept this long, whatever the party size. */
  stayMinutes: Minutes.nullable().default(null),
})
export type MealPeriod = z.infer<typeof MealPeriod>

/** Dates with their own sittings, such as Ramadan. They replace the normal ones. */
export const SpecialDays = z
  .object({
    name: Name,
    nameAr: z.string().trim().max(120).default(''),
    from: IsoDate,
    to: IsoDate,
    periods: z.array(MealPeriod).min(1).max(8),
  })
  .refine((d) => d.to >= d.from, { path: ['to'], message: 'The last day comes before the first' })
export type SpecialDays = z.infer<typeof SpecialDays>

export const DepositRule = z.object({
  /** Applies to parties of this size and larger. The rule with the largest size that fits wins. */
  minParty: Party,
  depositPerGuestFils: PositiveFils,
  noShowFeePerGuestFils: PositiveFils,
  /** Cancelling later than this many hours before also counts for the fee. */
  lateCancelHours: z.int().min(0).max(240).default(24),
})
export type DepositRule = z.infer<typeof DepositRule>

/**
 * What a booking costs, by table, area, day, time, party size and event night. The first rule that fits wins. All
 * amounts zero means "nothing asked".
 */
export const SpendRule = z
  .object({
    id: Id,
    name: z.string().trim().max(120).default(''),
    /** Empty means any. */
    areaIds: z.array(Id).max(50).default([]),
    tableIds: z.array(Id).max(400).default([]),
    /** 0 is Sunday. Empty means every day. */
    days: z.array(z.int().min(0).max(6)).max(7).default([]),
    from: Hhmm.nullable().default(null),
    to: Hhmm.nullable().default(null),
    minParty: Party.default(1),
    eventNight: z.enum(['any', 'only', 'never']).default('any'),
    minSpendFils: z.int().min(0).max(100_000_000).default(0),
    /** Paid online when booking, unless everything is paid ahead. */
    depositFils: z.int().min(0).max(100_000_000).default(0),
    /** The whole minimum spend is paid when booking. */
    prepay: z.boolean().default(false),
    /** The amounts are for each guest, not for the table. */
    perPerson: z.boolean().default(false),
    /** Kept from what was paid on a no-show or a late cancellation. */
    feeFils: z.int().min(0).max(100_000_000).default(0),
    lateCancelHours: z.int().min(0).max(240).default(24),
  })
  .refine((r) => !r.prepay || r.minSpendFils > 0, {
    path: ['minSpendFils'],
    message: 'Paying everything ahead needs a minimum spend',
  })
export type SpendRule = z.infer<typeof SpendRule>

export const BookingRules = z.object({
  /** Where the prayer room is, such as "First floor, beside the lifts". Guests who ask are told. */
  prayerRoom: z.string().trim().max(200).nullable().default(null),
  /** Guests choose their table on the plan of the venue. "Any table" stays. */
  pickTable: z.boolean().default(true),
  /** How long a table is kept for a guest who is deciding or paying. */
  holdMinutes: z.int().min(3).max(60).default(10),
  spend: z.array(SpendRule).max(100).default([]),
  /** Guests at the door put themselves on the waiting list from their own phone. */
  waitlistOnline: z.boolean().default(false),
  /** A number guests may write to. The booking page then has a button that opens WhatsApp; booking never needs it. */
  whatsapp: z.union([z.literal(''), Phone]).default(''),
  /** A booked guest orders and pays food and drinks before coming. */
  orderAhead: z.boolean().default(false),
  /** Cancelling this many hours before gives what was ordered ahead back. Null: no refund once paid. */
  aheadFreeHours: z.int().min(0).max(240).nullable().default(null),
  /** Shisha ahead, at a smoking table, with the age confirmed and the ID seen at the table. */
  aheadShisha: z.boolean().default(false),
  /** Alcohol ahead, at a table the licence covers, with the age confirmed and the ID seen at the table. */
  aheadAlcohol: z.boolean().default(false),
  /** Menu items offered while booking, such as a set menu, a cake or a bottle. Paid as food ordered ahead. */
  aheadExtras: z.array(Id).max(12).default([]),
  /** Guests can ask to be told when a full time frees up. */
  tellWhenFree: z.boolean().default(false),
  /** What staff get ready for a booking with an occasion, such as flowers or a song. */
  occasionTasks: z
    .array(z.object({ occasion: Occasion, tasks: z.array(z.string().trim().min(1).max(80)).max(12) }))
    .max(4)
    .default([]),
  /** After a guest takes a table, offer a free one with a view for its higher minimum spend. */
  offerBetter: z.boolean().default(false),
  /** Guests can book on the public page. */
  online: z.boolean().default(false),
  /** When an online booking needs a code sent to the mobile: never, when a night fills fast, or always. */
  confirmPhone: z.enum(['never', 'busy', 'always']).default('busy'),
  /** This many online bookings for one night within an hour is unusually fast. */
  busyPerHour: z.int().min(1).max(500).default(15),
  periods: z
    .array(MealPeriod)
    .max(12)
    .default([
      { name: 'All day', nameAr: 'طوال اليوم', days: [], from: '12:00', to: '22:00', stayMinutes: null },
    ]),
  slotMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]).default(30),
  /** How long a table is kept, by party size. The first line that covers the party applies. */
  stays: z
    .array(z.object({ upTo: Party, minutes: Minutes }))
    .min(1)
    .max(10)
    .default([
      { upTo: 2, minutes: 90 },
      { upTo: 4, minutes: 105 },
      { upTo: 6, minutes: 120 },
      { upTo: 500, minutes: 150 },
    ]),
  /** Most guests who may arrive in the same quarter hour. Null means no limit. */
  coversPerQuarterHour: z.int().min(1).max(1000).nullable().default(null),
  onlineMinParty: Party.default(1),
  onlineMaxParty: Party.default(10),
  /** How long before arrival a guest can still book, change or cancel online. */
  noticeMinutes: z.int().min(0).max(10_080).default(60),
  maxDaysAhead: z.int().min(1).max(365).default(60),
  closedDates: z.array(IsoDate).max(200).default([]),
  specialDays: z.array(SpecialDays).max(30).default([]),
  /** Reminders become due this many hours before arrival. */
  reminderHours: z.array(z.int().min(1).max(168)).max(4).default([24, 3]),
  /** After this many minutes a party that has not come is shown as late. */
  graceMinutes: z.int().min(0).max(120).default(15),
  deposits: z.array(DepositRule).max(10).default([]),
  /**
   * With a server in the venue: what an online booking for the next 24 hours is while that server has not been heard
   * from. request: somebody must say yes by a time the guest is told. confirm: confirmed as always.
   */
  whenCutOff: z.enum(['request', 'confirm']).default('request'),
  cutOffMinutes: z.int().min(2).max(120).default(10),
  /** How long a request waits for its answer. */
  answerMinutes: z.int().min(5).max(180).default(15),
  /**
   * Whether VAT is inside a no-show or late-cancellation fee that is kept. The FTA treats such charges of hotels as
   * taxable; restaurants are not named (docs/research/01, VATP001), so it can be switched off.
   */
  feeVat: z.boolean().default(true),
})
export type BookingRules = z.infer<typeof BookingRules>

export const Reservation = z.object({
  id: Id,
  businessDay: IsoDate,
  at: IsoDateTime,
  durationMinutes: z.int(),
  partySize: z.int(),
  tableIds: z.array(Id),
  status: ReservationStatus,
  source: ReservationSource,
  /** The booking site it came through, as it was named then. */
  channelName: z.string().nullable().default(null),
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable().default(null),
  language: Language,
  guestId: Id.nullable(),
  notes: z.string().nullable(),
  /** What somebody in the party must not eat. It goes onto the order when they sit down. */
  allergies: z.array(Allergen).default([]),
  /** Whether the guest agreed that they are kept. */
  allergyConsent: z.boolean().default(false),
  occasion: Occasion.nullable(),
  highChairs: z.int(),
  needs: z.array(GuestNeed).default([]),
  seating: SeatingWish,
  smoking: z.boolean(),
  marketingConsent: z.boolean(),
  depositFils: z.int(),
  /** What of the deposit has been received and not given back. */
  depositPaidFils: z.int().default(0),
  noShowFeeFils: z.int(),
  overbooked: z.boolean(),
  minSpendFils: z.int().default(0),
  /** Food and drinks ordered and paid before coming. */
  aheadFils: z.int().default(0),
  /** A request still waiting for a yes, until then. */
  confirmBy: IsoDateTime.nullable().default(null),
  /** Confirmed while the venue's server could not be reached. */
  blind: z.boolean().default(false),
  /** Something was ordered ahead, paid or about to be. */
  ahead: z.boolean().default(false),
  /** The guest picked the table on the plan. */
  chosenByGuest: z.boolean().default(false),
  /** Not paid yet: the table is let go then. */
  payBy: IsoDateTime.nullable().default(null),
  /** The guest is on the do-not-serve list. */
  blocked: z.boolean().default(false),
  lateMinutes: z.int().nullable(),
  /** What the waiting guest was told, in minutes. */
  quotedMinutes: z.int().nullable(),
  cancelReason: z.string().nullable(),
  createdAt: IsoDateTime,
  arrivedAt: IsoDateTime.nullable(),
  seatedAt: IsoDateTime.nullable(),
  leftAt: IsoDateTime.nullable(),
})
export type Reservation = z.infer<typeof Reservation>

const Details = {
  notes: z.string().trim().max(500).nullish(),
  allergies: z.array(Allergen).default([]),
  /**
   * The guest said yes to keeping their allergies, which say something about health. Without it they are there for
   * the visit, so that the kitchen is warned, and removed after it.
   */
  allergyConsent: z.boolean().optional(),
  occasion: Occasion.nullish(),
  highChairs: z.int().min(0).max(20).default(0),
  needs: z.array(GuestNeed).max(3).default([]),
  seating: SeatingWish.default('any'),
  smoking: z.boolean().default(false),
  language: Language.default('en'),
  marketingConsent: z.boolean().default(false),
}

export const BookInput = z.object({
  date: IsoDate,
  time: Hhmm,
  partySize: Party,
  name: Name,
  phone: Phone.nullish(),
  source: ReservationSource.exclude(['walk_in']).default('phone'),
  /** Leave out to have the best free tables chosen. */
  tableIds: z.array(Id).max(10).optional(),
  ...Details,
})
export type BookInput = z.infer<typeof BookInput>

export const ChangeInput = z.object({
  /** Said to the guest with the change, on their booking page and with the message. */
  message: z.string().trim().max(300).optional(),
  date: IsoDate.optional(),
  time: Hhmm.optional(),
  partySize: Party.optional(),
  name: Name.optional(),
  phone: Phone.nullish(),
  tableIds: z.array(Id).max(10).optional(),
  durationMinutes: Minutes.optional(),
  notes: z.string().trim().max(500).nullish(),
  allergies: z.array(Allergen).optional(),
  allergyConsent: z.boolean().optional(),
  occasion: Occasion.nullish(),
  highChairs: z.int().min(0).max(20).optional(),
  needs: z.array(GuestNeed).max(3).optional(),
})
export type ChangeInput = z.infer<typeof ChangeInput>

export const OverbookInput = z.union([
  z.object({ reservationId: Id, change: ChangeInput }),
  z.object({ book: BookInput }),
])

export const PartyInput = z.object({
  partySize: Party,
  name: z.string().trim().max(120).nullish(),
  phone: Phone.nullish(),
  tableIds: z.array(Id).max(10).optional(),
  ...Details,
})
export type PartyInput = z.infer<typeof PartyInput>
export const WaitlistInput = PartyInput.extend({ name: Name, phone: Phone })
export type WaitlistInput = z.infer<typeof WaitlistInput>

export const StatusAction = z.enum([
  /** Not seated after all, while nothing was ordered. */
  'unseat',
  'arrive',
  'seat',
  'late',
  'no_show',
  'cancel',
  /** The party has gone and the table is free. */
  'finish',
  /** Tell a waiting party their table is ready. */
  'ready',
  /** Undo a cancellation or a no-show marked by mistake. */
  'restore',
])
export type StatusAction = z.infer<typeof StatusAction>

export const Slot = z.object({
  time: z.string(),
  at: IsoDateTime,
  period: z.string(),
  periodAr: z.string(),
  free: z.boolean(),
})
export type Slot = z.infer<typeof Slot>

export const HostDay = z.object({
  date: IsoDate,
  today: IsoDate,
  now: IsoDateTime,
  graceMinutes: z.int(),
  reservations: z.array(Reservation),
  /** Tables in use right now, by a party on this list or by an order, and when each should be free. */
  occupied: z.array(z.object({ tableId: Id, freeAt: IsoDateTime, reservationId: Id.nullable() })),
})
export type HostDay = z.infer<typeof HostDay>

export const WaitQuote = z.object({
  /** Null when no table is likely within the next four hours. */
  minutes: z.int().nullable(),
  ahead: z.int(),
})

export const ReportRow = z.object({
  bookings: z.int(),
  covers: z.int(),
  noShows: z.int(),
  cancelled: z.int(),
})
export const ReservationReport = z.object({
  total: ReportRow,
  /** Share of parties that were expected and never came, in basis points. */
  /** From seated to gone, over parties that have left. */
  averageTurnMinutes: z.number().int().nullable(),
  noShowRateBp: z.int(),
  /** Bookings of partners are told apart by the channel they came through. */
  bySource: z.array(ReportRow.extend({ source: ReservationSource, channel: z.string().nullable() })),
  reservations: z.array(Reservation),
})
export type ReservationReport = z.infer<typeof ReservationReport>

/** A booking site connected to one branch. The practice one books for real on a test system and nowhere else. */
export const ChannelKind = z.enum(['practice', 'partner'])
export type ChannelKind = z.infer<typeof ChannelKind>

export const BookingChannel = z.object({
  id: Id,
  name: z.string(),
  kind: ChannelKind,
  enabled: z.boolean(),
  /** Where the partner sends its calls, each operation after a slash. */
  address: z.string(),
})
export type BookingChannel = z.infer<typeof BookingChannel>

// ---- What a partner sends and gets. Signed: docs/modules/reservations.md, "Booking channels". ----

const PartnerRef = z.string().trim().min(1).max(100)
export const ChannelAvailability = z.object({ date: IsoDate, partySize: Party })
export const ChannelBook = z.object({
  /** The partner's own reference of the booking. Sent again, it changes nothing. */
  ref: PartnerRef,
  date: IsoDate,
  time: Hhmm,
  partySize: Party,
  name: Name,
  phone: Phone,
  language: Language.default('en'),
  notes: z.string().trim().max(500).nullish(),
  /** What somebody in the party cannot eat, where the partner asks for it. */
  allergies: z.array(Allergen).max(20).default([]),
  /** The guest's own yes to keeping them past the visit. */
  allergyConsent: z.boolean().optional(),
})
export type ChannelBook = z.infer<typeof ChannelBook>
export const ChannelChange = z.object({
  ref: PartnerRef,
  date: IsoDate,
  time: Hhmm,
  partySize: Party,
  /** Left out, what the booking says stays. */
  allergies: z.array(Allergen).max(20).optional(),
  allergyConsent: z.boolean().optional(),
})
export type ChannelChange = z.infer<typeof ChannelChange>
export const ChannelRef = z.object({ ref: PartnerRef })

export interface ChannelBooking {
  ref: string
  status: z.infer<typeof ReservationStatus>
  date: string
  time: string
  at: string
  partySize: number
  /** The guest's own page: to change, cancel or pay a deposit. */
  manageUrl: string
}

export const BookingVenue = z.object({
  name: z.string(),
  nameAr: z.string().nullable(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  address: z.string().nullable(),
  addressAr: z.string().nullable(),
  phone: z.string().nullable(),
  online: z.boolean(),
  minParty: z.int(),
  maxParty: z.int(),
  firstDate: IsoDate,
  lastDate: IsoDate,
  /** What a party of which size pays, shown before booking. */
  deposits: z.array(DepositRule),
  /** Per guest, told before a table is booked. Null: there is none. */
  minimumChargeFils: z.int().nullable(),
  brand: GuestBrand,
  pickTable: z.boolean().default(true),
  /** What is asked depends on the table and time, and is said once they are chosen. */
  pricedByTable: z.boolean().default(false),
  /** What can be added while booking; empty unless ordering ahead is open. */
  extras: z
    .array(
      z.object({
        id: Id,
        name: z.string(),
        nameAr: z.string().nullable(),
        priceFils: z.int(),
        allergens: z.array(Allergen),
        needsId: z.boolean(),
      }),
    )
    .default([]),
  /** Occasions the venue gets something ready for, offered while booking. */
  occasions: z.array(Occasion).default([]),
  /** Where the prayer room is. Null: the venue has said nothing of one. */
  prayerRoom: z.string().nullable().default(null),
  /** A guest can ask to be told when a full time frees up. */
  tellWhenFree: z.boolean().default(false),
  /** The waiting list can be joined from a phone now. */
  waitlist: z.boolean().default(false),
  /** Digits only, with the country code. */
  whatsapp: z.string().nullable().default(null),
})
export type BookingVenue = z.infer<typeof BookingVenue>

export const GuestPicture = VenuePicture.pick({
  id: true,
  subject: true,
  subjectId: true,
  fileId: true,
  altEn: true,
  altAr: true,
  view: true,
  source: true,
})
export type GuestPicture = z.infer<typeof GuestPicture>

/** What a guest sees of their own booking, through their private link. */
export const GuestBooking = z.object({
  highChairs: z.int().default(0),
  needs: z.array(GuestNeed).default([]),
  /** Not confirmed yet: the venue answers by this time. */
  confirmBy: IsoDateTime.nullable().default(null),
  /** The venue could not confirm the request. */
  declined: z.boolean().default(false),
  /** Money for food paid ahead that is going back, as the payment company has it. */
  refund: z
    .object({ fils: z.int(), state: z.enum(['sending', 'sent', 'problem']), sentAt: IsoDateTime.nullable() })
    .nullable()
    .default(null),
  branchId: Id,
  at: IsoDateTime,
  partySize: z.int(),
  name: z.string(),
  status: ReservationStatus,
  /** False once it is too close to the time, or the booking is over. */
  canChange: z.boolean(),
  /** False once a late cancellation would cost: it can then be cancelled here, not moved or made smaller. */
  canMove: z.boolean(),
  depositFils: z.int(),
  depositPaidFils: z.int(),
  /** Of the deposit: what paid the bill, and what is left of it and still to be given back. */
  depositUsedFils: z.int().default(0),
  depositBackFils: z.int().default(0),
  /** The deposit can be paid from this page now. */
  canPay: z.boolean(),
  noShowFeeFils: z.int(),
  /** For a party on the waiting list: how many wait before it, and the minutes it was told. */
  waitAhead: z.int().nullable().default(null),
  waitMinutes: z.int().nullable().default(null),
  /** Of what was paid, what cancelling now would keep and what would come back. */
  cancelKeptFils: z.int().default(0),
  cancelBackFils: z.int().default(0),
  /** Paid ahead, and what of it cancelling now would give back. */
  aheadFils: z.int().default(0),
  aheadBackFils: z.int().default(0),
  /** Food can be ordered ahead for this booking, or has been. */
  canOrderAhead: z.boolean().default(false),
  /** What somebody in the party must not eat, as the venue has it. */
  allergies: z.array(Allergen).default([]),
  /** Cancelling this long before costs nothing. Null when no fee was agreed. */
  lateCancelHours: z.int().nullable(),
  durationMinutes: z.int().default(120),
  tableNames: z.array(z.string()).default([]),
  minSpendFils: z.int().default(0),
  payBy: IsoDateTime.nullable().default(null),
  /** What the venue said when it changed the booking. */
  venueNote: z.string().nullable().default(null),
  /** Opens a map at the venue. Null when neither a place nor an address is known. */
  mapUrl: z.string().nullable().default(null),
  /** Of the guest's table, its area and the venue. */
  pictures: z.array(GuestPicture).default([]),
})
export type GuestBooking = z.infer<typeof GuestBooking>

export const OnlineBookInput = z.object({
  date: IsoDate,
  time: Hhmm,
  partySize: Party,
  name: Name,
  phone: Phone,
  language: Language,
  allergies: z.array(Allergen).default([]),
  /** A separate yes to keeping the allergies, which say something about health. Needed with them. */
  allergyConsent: z.literal(true).optional(),
  marketingConsent: z.boolean().default(false),
  occasion: Occasion.nullish(),
  /** Made up by the page, so that tapping twice books once. */
  requestKey: z.uuid(),
  /** The code sent to the mobile, where one is asked. */
  phoneCode: z.string().trim().max(10).optional(),
  highChairs: z.int().min(0).max(6).default(0),
  needs: z.array(GuestNeed).max(3).default([]),
  /** The table picked on the plan. Left out, the best free one is given. */
  tableId: Id.optional(),
  /** What the hold of the picked table answered with. */
  holdKey: z.string().max(100).optional(),
  /** The guest says everybody is at least this old. */
  confirmedAge: z.int().min(0).max(99).optional(),
  email: z.email().max(200).optional(),
})

export const TableStatus = z.enum(['free', 'taken', 'too_small', 'call'])
export type TableStatus = z.infer<typeof TableStatus>

export const TablePriceTerms = z.object({
  minSpendFils: z.int(),
  /** Paid when booking. */
  payFils: z.int(),
  prepay: z.boolean(),
  feeFils: z.int(),
  lateCancelHours: z.int(),
})
export type TablePriceTerms = z.infer<typeof TablePriceTerms>

/** The plan of the venue at one time, as a guest sees it: nothing about who else comes, only free or not. */
export const GuestPlan = z.object({
  time: Hhmm,
  at: IsoDateTime,
  holdMinutes: z.int(),
  eventNight: z.boolean(),
  offerBetter: z.boolean(),
  areas: z.array(
    z.object({
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      smoking: z.boolean(),
      outdoor: z.boolean(),
      sunFrom: z.string().nullable(),
      sunTo: z.string().nullable(),
      noise: z.enum(['quiet', 'lively', 'loud']).nullable(),
      room: Room,
    }),
  ),
  tables: z.array(
    PlanTable.pick({
      id: true,
      areaId: true,
      name: true,
      seats: true,
      kind: true,
      features: true,
      x: true,
      y: true,
      width: true,
      height: true,
      rotation: true,
      shape: true,
    }).extend({
      status: TableStatus,
      /** Pushed together with these for the party. */
      joins: z.array(z.string()),
      price: TablePriceTerms.nullable(),
      /** The youngest anybody may be at this table, where the law sets an age. */
      ageAsk: z.int().nullable(),
    }),
  ),
  pictures: z.array(GuestPicture),
  /** What "any table" costs, and the age it needs. */
  anyTable: z.object({ price: TablePriceTerms.nullable(), ageAsk: z.int().nullable() }),
})
export type GuestPlan = z.infer<typeof GuestPlan>

export const AheadOrder = z.object({
  number: z.int(),
  state: z.enum(['unpaid', 'paid', 'cancelled']),
  totalFils: z.int(),
  readyAt: IsoDateTime.nullable(),
  lines: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable(), qty: z.int() })),
})
export type AheadOrder = z.infer<typeof AheadOrder>

export const OccasionList = z.object({ tasks: z.array(z.object({ task: z.string(), done: z.boolean() })) })
export type OccasionList = z.infer<typeof OccasionList>

export const OrderAhead = z.object({
  menu: GuestMenu,
  /** The first and last moment the food can be asked for. */
  earliest: IsoDateTime,
  latest: IsoDateTime,
  /** Null: no refund once paid. */
  freeHours: z.int().nullable(),
  /** The food can be asked for exactly as the fast is broken, at this moment. Null: not that day or hour. */
  maghrib: IsoDateTime.nullable(),
  order: AheadOrder.nullable(),
})
export type OrderAhead = z.infer<typeof OrderAhead>

const BranchParams = z.object({ branchId: Id })
const LOOK = { max: 300, minutes: 5 }
const WRITE = { max: 40, minutes: 60 }
const TokenParams = z.object({ token: z.string().min(20).max(200) })
const Day = z.object({ date: IsoDate, partySize: z.coerce.number().int().min(1).max(500) })

export const reservationsApi = {
  ...briefingApi,
  day: endpoint({
    method: 'GET',
    path: '/reservations/day',
    summary: 'Everything the host needs for one day',
    access: 'reservations.view',
    scope: 'branch',
    query: z.object({ date: IsoDate.optional() }),
    response: HostDay,
  }),
  availability: endpoint({
    method: 'GET',
    path: '/reservations/availability',
    summary: 'Times of a day and whether a party of this size fits',
    access: 'reservations.view',
    scope: 'branch',
    query: Day.extend({
      seating: SeatingWish.default('any'),
      smoking: z.enum(['true', 'false']).default('false'),
      /** The booking being moved, so it does not block itself. */
      ignore: Id.optional(),
    }),
    response: z.array(Slot),
  }),
  waitQuote: endpoint({
    method: 'GET',
    path: '/reservations/wait',
    summary: 'How long a walk-in party would wait',
    access: 'reservations.view',
    scope: 'branch',
    query: z.object({ partySize: z.coerce.number().int().min(1).max(500) }),
    response: WaitQuote,
  }),
  book: endpoint({
    method: 'POST',
    path: '/reservations',
    summary: 'Book a table',
    access: 'reservations.manage',
    scope: 'branch',
    body: BookInput,
    response: Reservation,
  }),
  overbook: endpoint({
    method: 'POST',
    path: '/reservations/overbook',
    summary: 'Book or move although the tables or the pace do not allow it',
    access: 'reservations.overbook',
    approval: true,
    scope: 'branch',
    body: OverbookInput,
    response: Reservation,
  }),
  change: endpoint({
    method: 'PUT',
    path: '/reservations/:id',
    summary: 'Change or move a reservation',
    access: 'reservations.manage',
    scope: 'branch',
    params: IdParams,
    body: ChangeInput,
    response: Reservation,
  }),
  guestLink: endpoint({
    method: 'GET',
    path: '/reservations/:id/link',
    summary: 'The private page of a booking, to send to the guest so they can pay or change',
    access: 'reservations.manage',
    scope: 'branch',
    params: IdParams,
    response: z.object({ url: z.string() }),
  }),
  occasionList: endpoint({
    method: 'GET',
    path: '/reservations/:id/occasion',
    summary: 'What is to be got ready for the occasion of a booking',
    access: 'reservations.view',
    scope: 'branch',
    params: IdParams,
    response: OccasionList,
  }),
  occasionTick: endpoint({
    method: 'POST',
    path: '/reservations/:id/occasion',
    summary: 'Tick off something got ready',
    access: 'reservations.manage',
    scope: 'branch',
    params: IdParams,
    body: z.object({ task: z.string().max(80), done: z.boolean() }),
    response: OccasionList,
  }),
  confirmRequest: endpoint({
    method: 'POST',
    path: '/reservations/:id/confirm',
    summary: 'Say yes or no to a booking request',
    access: 'reservations.manage',
    scope: 'branch',
    // Requests wait precisely while the venue cannot be reached, so the cloud answers them.
    only: 'cloud',
    params: IdParams,
    body: z.object({ yes: z.boolean() }),
    response: Ok,
  }),
  setStatus: endpoint({
    method: 'POST',
    path: '/reservations/:id/status',
    summary: 'Arrived, seated, late, no-show, cancelled or gone',
    access: 'reservations.manage',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      action: StatusAction,
      tableIds: z.array(Id).max(10).optional(),
      lateMinutes: z.int().min(5).max(240).optional(),
      reason: z.string().trim().max(200).optional(),
      /** With arrive or seat: staff mean it although the booking is for another day. */
      anyway: z.boolean().optional(),
      /** With cancel or no_show: the restaurant cancelled, or excuses the guest. Nothing is kept. */
      waiveFee: z.boolean().optional(),
    }),
    response: Reservation,
  }),
  walkIn: endpoint({
    method: 'POST',
    path: '/reservations/walk-ins',
    summary: 'Seat a party that came without booking',
    access: 'reservations.manage',
    scope: 'branch',
    body: PartyInput,
    response: Reservation,
  }),
  addToWaitlist: endpoint({
    method: 'POST',
    path: '/reservations/waitlist',
    summary: 'Put a party on the waiting list',
    access: 'reservations.manage',
    scope: 'branch',
    body: WaitlistInput,
    response: Reservation,
  }),
  getRules: endpoint({
    method: 'GET',
    path: '/reservations/rules',
    summary: 'Booking rules of this branch and the address of its booking page',
    access: 'reservations.view',
    scope: 'branch',
    response: z.object({ rules: BookingRules, bookingUrl: z.string() }),
  }),
  saveRules: endpoint({
    method: 'PUT',
    path: '/reservations/rules',
    summary: 'Change the booking rules',
    access: 'reservations.settings',
    scope: 'branch',
    body: BookingRules,
    response: Ok,
  }),
  channels: endpoint({
    method: 'GET',
    path: '/reservations/channels',
    summary: 'Booking sites connected to this branch',
    access: 'reservations.settings',
    scope: 'branch',
    response: z.object({
      channels: z.array(BookingChannel),
      practiceAvailable: z.boolean(),
      /** Booking sites with an interface of their own, and where they stand. */
      sites: z.array(ConnectorInfo),
    }),
  }),
  saveChannel: endpoint({
    method: 'PUT',
    path: '/reservations/channels/:id',
    summary: 'Connect a booking site, or change it',
    access: 'reservations.settings',
    secret: true,
    scope: 'branch',
    params: IdParams,
    body: z.object({ name: Name, kind: ChannelKind, enabled: z.boolean() }),
    /** The secret is shown once, when the channel is made. */
    response: z.object({ secret: z.string().nullable() }),
  }),
  newChannelSecret: endpoint({
    method: 'POST',
    path: '/reservations/channels/:id/secret',
    summary: 'Give a booking site a new secret, ending the old one',
    access: 'reservations.settings',
    secret: true,
    scope: 'branch',
    params: IdParams,
    response: z.object({ secret: z.string() }),
  }),
  practiceBooking: endpoint({
    method: 'POST',
    path: '/reservations/channels/:id/practice',
    summary: 'Have the practice channel book a table, as a partner would',
    access: 'reservations.settings',
    scope: 'branch',
    params: IdParams,
    response: Reservation,
  }),
  report: endpoint({
    method: 'GET',
    path: '/reservations/report',
    summary: 'Bookings, covers, no-shows and sources between two dates',
    access: 'reservations.view_report',
    scope: 'branch',
    query: z.object({ from: IsoDate, to: IsoDate }),
    response: ReservationReport,
  }),

  aheadOfBooking: endpoint({
    method: 'GET',
    path: '/reservations/:id/ahead',
    summary: 'What a booking ordered and paid ahead',
    access: 'reservations.view',
    scope: 'branch',
    params: IdParams,
    response: z.object({ order: AheadOrder.nullable(), idNeeded: z.boolean() }),
  }),
  aheadIdSeen: endpoint({
    method: 'POST',
    path: '/reservations/:id/ahead/id-seen',
    summary: 'The ID was seen at the table: make what waited for it',
    access: 'reservations.manage',
    scope: 'branch',
    params: IdParams,
    body: z.object({ document: z.enum(['emirates_id', 'passport', 'driving_licence', 'gcc_id']) }),
    response: Ok,
  }),
  aheadCannotServe: endpoint({
    method: 'POST',
    path: '/reservations/:id/ahead/cannot-serve',
    summary: 'The venue cannot serve something paid ahead: its money goes back at once',
    access: 'payments.refund',
    approval: true,
    scope: 'branch',
    params: IdParams,
    body: z.object({
      requestId: Id,
      lineIds: z.array(Id).min(1).max(100),
      message: z.string().trim().max(300).optional(),
    }),
    response: Ok,
  }),
  orderSpend: endpoint({
    method: 'GET',
    path: '/reservations/orders/:id/spend',
    summary: 'How much of a booking’s minimum spend its bill still lacks',
    access: 'reservations.view',
    scope: 'branch',
    params: IdParams,
    response: z.object({
      spend: z
        .object({
          bookingId: Id,
          minSpendFils: z.int(),
          spentFils: z.int(),
          remainingFils: z.int(),
        })
        .nullable(),
    }),
  }),
  shortfall: endpoint({
    method: 'POST',
    path: '/reservations/orders/:id/shortfall',
    summary: 'Charge what is missing to the minimum, or let it go with a manager',
    access: 'reservations.manage',
    approval: true,
    scope: 'branch',
    params: IdParams,
    body: z.object({
      action: z.enum(['charge', 'waive']),
      /** Why the minimum is let go. Needed to let it go. */
      reason: z.string().trim().min(1).max(200).optional(),
    }),
    response: z.object({ remainingFils: z.int() }),
  }),
  venue: endpoint({
    method: 'GET',
    path: '/reservations/public/:branchId',
    summary: 'The restaurant behind a booking page',
    access: 'public',
    limit: LOOK,
    params: BranchParams,
    response: BookingVenue,
  }),
  onlineTimes: endpoint({
    method: 'GET',
    path: '/reservations/public/:branchId/times',
    summary: 'Free times a guest can book',
    access: 'public',
    limit: LOOK,
    params: BranchParams,
    query: Day.extend({ token: z.string().max(200).optional() }),
    response: z.array(z.object({ time: z.string(), at: IsoDateTime })),
  }),
  onlineFull: endpoint({
    method: 'GET',
    path: '/reservations/public/:branchId/full',
    summary: 'Times that are full, for a guest to ask about',
    access: 'public',
    limit: LOOK,
    params: BranchParams,
    query: Day,
    response: z.array(z.object({ time: z.string(), at: IsoDateTime })),
  }),
  onlineWant: endpoint({
    method: 'POST',
    path: '/reservations/public/:branchId/tell-me',
    summary: 'A guest asks to be told when a table frees up',
    access: 'public',
    limit: WRITE,
    params: BranchParams,
    body: z.object({
      date: IsoDate,
      time: Hhmm,
      partySize: Party,
      name: Name,
      phone: Phone,
      language: Language,
    }),
    response: Ok,
  }),
  onlineDays: endpoint({
    method: 'GET',
    path: '/reservations/public/:branchId/days',
    summary: 'The days that can be booked for a party',
    access: 'public',
    limit: LOOK,
    params: BranchParams,
    query: z.object({
      partySize: z.coerce.number().int().min(1).max(500),
      token: z.string().max(200).optional(),
    }),
    response: z.array(z.object({ date: IsoDate, free: z.boolean() })),
  }),
  onlinePlan: endpoint({
    method: 'GET',
    path: '/reservations/public/:branchId/plan',
    summary: 'The tables of the venue at one time, free or not',
    access: 'public',
    limit: LOOK,
    params: BranchParams,
    query: Day.extend({
      time: Hhmm,
      token: z.string().max(200).optional(),
      holdKey: z.string().max(100).optional(),
    }),
    response: GuestPlan,
  }),
  onlineHold: endpoint({
    method: 'POST',
    path: '/reservations/public/:branchId/hold',
    summary: 'A guest holds a table for a moment while deciding',
    access: 'public',
    limit: WRITE,
    secret: true,
    params: BranchParams,
    body: z.object({
      date: IsoDate,
      time: Hhmm,
      partySize: Party,
      tableId: Id,
      /** The hold of this page so far: it is let go. */
      holdKey: z.string().max(100).optional(),
    }),
    response: z.object({ holdKey: z.string(), expiresAt: IsoDateTime }),
  }),
  onlinePhoneCode: endpoint({
    method: 'POST',
    path: '/reservations/public/:branchId/phone-code',
    summary: 'Send a code to the mobile of a guest who is booking',
    access: 'public',
    limit: { max: 10, minutes: 60 },
    secret: true,
    params: BranchParams,
    body: z.object({ phone: Phone, language: Language }),
    response: z.object({ ok: z.literal(true), testCode: z.string().optional() }),
  }),
  onlineBook: endpoint({
    method: 'POST',
    path: '/reservations/public/:branchId',
    summary: 'A guest books a table',
    access: 'public',
    limit: WRITE,
    secret: true,
    params: BranchParams,
    body: OnlineBookInput,
    response: z.object({ token: z.string(), booking: GuestBooking }),
  }),
  myBooking: endpoint({
    method: 'GET',
    path: '/reservations/manage/:token',
    summary: 'A guest looks at their booking',
    access: 'public',
    limit: LOOK,
    params: TokenParams,
    response: GuestBooking,
  }),
  myWallet: endpoint({
    method: 'GET',
    path: '/reservations/manage/:token/wallet',
    summary: 'A booking as a card for the guest’s wallet',
    access: 'public',
    limit: LOOK,
    secret: true,
    params: TokenParams,
    response: WalletLinks,
  }),
  myDeposit: endpoint({
    method: 'POST',
    path: '/reservations/manage/:token/deposit',
    summary: 'A guest pays the deposit of their booking',
    access: 'public',
    limit: WRITE,
    params: TokenParams,
    response: z.object({ payUrl: z.string() }),
  }),
  myChange: endpoint({
    method: 'PUT',
    path: '/reservations/manage/:token',
    summary: 'A guest moves their booking',
    access: 'public',
    limit: WRITE,
    params: TokenParams,
    body: z.object({
      date: IsoDate,
      time: Hhmm,
      partySize: Party,
      tableId: Id.optional(),
      confirmedAge: z.int().min(0).max(99).optional(),
    }),
    response: GuestBooking,
  }),
  myAllergies: endpoint({
    method: 'PUT',
    path: '/reservations/manage/:token/allergies',
    summary: 'A guest corrects the allergies of their booking',
    access: 'public',
    limit: WRITE,
    params: TokenParams,
    body: z.object({
      allergies: z.array(Allergen).max(20),
      /** The same yes as when booking or ordering. Needed to keep any allergy; none is needed to take them all off. */
      allergyConsent: z.literal(true).optional(),
    }),
    response: GuestBooking,
  }),
  myOrderAhead: endpoint({
    method: 'GET',
    path: '/reservations/manage/:token/order-ahead',
    summary: 'What a booked guest can order before coming',
    access: 'public',
    limit: LOOK,
    params: TokenParams,
    response: OrderAhead,
  }),
  myOrderSend: endpoint({
    method: 'POST',
    path: '/reservations/manage/:token/order-ahead',
    summary: 'A booked guest orders ahead and pays',
    access: 'public',
    limit: WRITE,
    params: TokenParams,
    body: z.object({
      lines: z.array(GuestLineInput).min(1).max(40),
      readyAt: IsoDateTime,
      /** On the table as the fast is broken, whatever `readyAt` says. */
      atMaghrib: z.boolean().optional(),
      /** The guest has read the refund rule and agrees. */
      acceptRule: z.literal(true),
      language: Language,
      /** The guest says everybody who has alcohol or shisha is at least this old. */
      confirmedAge: z.int().min(0).max(99).optional(),
    }),
    response: z.object({ payUrl: z.string() }),
  }),
  myOrderTime: endpoint({
    method: 'PUT',
    path: '/reservations/manage/:token/order-ahead',
    summary: 'A guest on the way or late moves when the food is wanted',
    access: 'public',
    limit: WRITE,
    params: TokenParams,
    body: z.object({ readyAt: IsoDateTime, atMaghrib: z.boolean().optional() }),
    response: OrderAhead,
  }),
  onlineWait: endpoint({
    method: 'POST',
    path: '/reservations/public/:branchId/wait',
    summary: 'A guest joins the waiting list from their own phone',
    access: 'public',
    limit: WRITE,
    secret: true,
    params: BranchParams,
    body: z.object({
      partySize: Party,
      name: Name,
      phone: Phone,
      language: Language,
      allergies: z.array(Allergen).default([]),
      /** The same yes as when booking or ordering. Needed with any allergy. */
      allergyConsent: z.literal(true).optional(),
      requestKey: z.uuid(),
    }),
    response: z.object({ token: z.string(), booking: GuestBooking }),
  }),
  myCancel: endpoint({
    method: 'POST',
    path: '/reservations/manage/:token/cancel',
    summary: 'A guest cancels their booking',
    access: 'public',
    limit: WRITE,
    params: TokenParams,
    /** What the guest was shown before saying yes. Nothing is cancelled if it is no longer so. */
    body: z.object({ keptFils: z.int(), backFils: z.int(), aheadBackFils: z.int() }).partial().nullish(),
    response: GuestBooking,
  }),
}

export * from './briefing.ts'
