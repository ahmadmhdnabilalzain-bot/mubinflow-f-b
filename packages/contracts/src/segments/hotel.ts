import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Name, Ok, OptionalText } from '../shared/fields.ts'

/** Hotel outlet and beach club. */

export const HOTEL_PROVIDERS = ['none', 'test', 'opera'] as const
export const HotelProvider = z.enum(HOTEL_PROVIDERS)
export type HotelProvider = z.infer<typeof HotelProvider>

export const HotelSettings = z.object({
  provider: HotelProvider,
  /** A hotel system answers, so rooms are charged through it. */
  connected: z.boolean(),
  /** What is still needed before the chosen hotel system works. */
  missing: z.array(z.string()),
  testAvailable: z.boolean(),
  /** The account of the hotel, which owes what is charged to its rooms and packages. */
  accountId: Id.nullable(),
  /** Charged here before the account was chosen, and so not on it yet. Zero while none is chosen. */
  unbookedFils: z.int(),
})
export type HotelSettings = z.infer<typeof HotelSettings>

export const HotelPackage = z.object({
  id: Id,
  /** The code the hotel system gives a stay, such as BB or HB. */
  code: z.string(),
  name: z.string(),
  nameAr: z.string().nullable(),
  /** What one person may take at this outlet in one business day. */
  perPersonFils: z.int(),
  active: z.boolean(),
  /** Dishes the guest pays for even with the package. */
  excludedItemIds: z.array(Id),
  limitPerBillFils: z.int().nullable(),
  /** "06:00". Both empty: any time. */
  fromTime: z.string().nullable(),
  toTime: z.string().nullable(),
  /** What one child may take. Null: a child counts like an adult. */
  childFils: z.int().nullable(),
})
export type HotelPackage = z.infer<typeof HotelPackage>

export const HotelPackageInput = z.object({
  code: z.string().trim().min(1).max(12),
  name: Name,
  nameAr: OptionalText,
  perPersonFils: z.int().min(1).max(10_000_000),
  active: z.boolean().default(true),
  excludedItemIds: z.array(Id).max(1_000).default([]),
  limitPerBillFils: z.int().min(1).max(10_000_000).nullish(),
  fromTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullish()
    .or(z.literal('')),
  toTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullish()
    .or(z.literal('')),
  childFils: z.int().min(0).max(10_000_000).nullish(),
})

export const HotelStay = z.object({
  room: z.string(),
  guestName: z.string(),
  persons: z.int(),
  packageCode: z.string().nullable(),
  checkOut: IsoDate.nullable(),
})
export type HotelStay = z.infer<typeof HotelStay>

export const RoomLookup = z.object({
  /** True when a hotel system answers. Without one, staff type the room and name. */
  connected: z.boolean(),
  stay: HotelStay.nullable(),
  /** What the package of this stay still covers today. Null without a package. */
  packageLeftFils: z.int().nullable(),
  packageName: z.string().nullable(),
  childRate: z.boolean(),
})
export type RoomLookup = z.infer<typeof RoomLookup>

const Room = z.string().trim().min(1).max(12)

export const RoomChargeInput = z.object({
  /** Made by the till. The same id again changes nothing. */
  paymentId: Id,
  room: Room,
  guestName: Name,
  amountFils: z.int().min(1).max(100_000_000),
  tipFils: z.int().min(0).max(10_000_000).default(0),
})

export const PackageChargeInput = z.object({
  paymentId: Id,
  room: Room,
  /** How many of the people in the room are children, where the package has a child rate. */
  children: z.int().min(0).max(20).default(0),
})

export const RoomPosting = z.object({
  id: Id,
  kind: z.enum(['charge', 'reversal', 'package']),
  /** The business day it happened, and the invoice it belongs to: what the hotel needs to check it. */
  day: IsoDate,
  invoiceNumber: z.string().nullable(),
  room: z.string(),
  guestName: z.string(),
  amountFils: z.int(),
  at: IsoDateTime,
  state: z.enum(['waiting', 'sent', 'failed', 'by_hand', 'dropped']),
  reference: z.string().nullable(),
  problem: z.string().nullable(),
  /** Of a package the hotel sold: billed to the hotel, never to the room. Also what is given back of it. */
  packageBilled: z.boolean(),
})
export type RoomPosting = z.infer<typeof RoomPosting>

export const SPOT_KINDS = ['sunbed', 'cabana', 'daybed', 'pass'] as const
export const SpotKind = z.enum(SPOT_KINDS)
export type SpotKind = z.infer<typeof SpotKind>

export const Spot = z.object({
  id: Id,
  name: z.string(),
  kind: SpotKind,
  zone: z.string().nullable(),
  /** Place on the map, counted from 1. */
  col: z.int(),
  row: z.int(),
  /** The menu item sold when it is booked, and its price. */
  menuItemId: Id,
  priceFils: z.int().nullable(),
  active: z.boolean(),
})
export type Spot = z.infer<typeof Spot>

export const SpotInput = z.object({
  name: Name,
  kind: SpotKind.exclude(['pass']),
  zone: OptionalText,
  col: z.int().min(1).max(30),
  row: z.int().min(1).max(60),
  menuItemId: Id,
  active: z.boolean().default(true),
})

export const SpotBooking = z.object({
  id: Id,
  spotId: Id.nullable(),
  day: IsoDate,
  name: z.string(),
  phone: z.string().nullable(),
  persons: z.int(),
  /** The pass bought, where there is no sunbed: an adult's or a child's. */
  passName: z.string().nullable(),
  passNameAr: z.string().nullable(),
  status: z.enum(['booked', 'arrived', 'cancelled']),
  paid: z.boolean(),
  checkId: Id.nullable(),
  orderId: Id.nullable(),
})
export type SpotBooking = z.infer<typeof SpotBooking>

export const BeachDay = z.object({ day: IsoDate, spots: z.array(Spot), bookings: z.array(SpotBooking) })
export type BeachDay = z.infer<typeof BeachDay>

export const SpotBookingInput = z.object({
  /** Null for a day pass without a sunbed. */
  spotId: Id.nullable(),
  /** The menu item of a pass without a sunbed. */
  menuItemId: Id.nullish(),
  day: IsoDate,
  name: Name,
  phone: OptionalText,
  persons: z.int().min(1).max(50),
})

export const BeachPage = z.object({
  online: z.boolean(),
  /** Day passes sold online. Sunbeds are sold at the price of their own item. */
  passItemIds: z.array(Id).max(20),
  /** Where guests book. */
  url: z.string(),
  /** False until a payment company is connected: guests pay first. */
  payable: z.boolean(),
})
export type BeachPage = z.infer<typeof BeachPage>

export const OnlineBeach = z.object({
  venueName: z.string(),
  venueNameAr: z.string().nullable(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  brand: z.object({ logoFileId: Id.nullable(), color: z.string().nullable() }),
  firstDate: IsoDate,
  lastDate: IsoDate,
  day: IsoDate,
  /** Free on that day. */
  spots: z.array(
    z.object({ id: Id, name: z.string(), kind: SpotKind, zone: z.string().nullable(), priceFils: z.int() }),
  ),
  passes: z.array(
    z.object({ menuItemId: Id, name: z.string(), nameAr: z.string().nullable(), priceFils: z.int() }),
  ),
})
export type OnlineBeach = z.infer<typeof OnlineBeach>

export const OnlineSpotInput = z.object({
  /** Made by the page, so a double tap books once. */
  requestId: Id,
  day: IsoDate,
  spotId: Id.nullable(),
  menuItemId: Id.nullish(),
  name: Name,
  phone: z.string().trim().min(6).max(20),
  persons: z.int().min(1).max(12),
  language: z.enum(['en', 'ar']),
})

export const OnlineSpotStatus = z.object({
  day: IsoDate,
  name: z.string(),
  /** The sunbed, or null for a day pass. */
  spot: z.string().nullable(),
  passName: z.string().nullable(),
  passNameAr: z.string().nullable(),
  persons: z.int(),
  status: z.enum(['waiting', 'paid', 'cancelled']),
})
export type OnlineSpotStatus = z.infer<typeof OnlineSpotStatus>

const BranchParams = z.object({ branchId: Id })

export const beachPublicApi = {
  page: endpoint({
    method: 'GET',
    path: '/public/segments/beach/:branchId',
    summary: 'What can be booked online on one day',
    access: 'public',
    limit: { max: 120, minutes: 10 },
    params: BranchParams,
    query: z.object({ day: IsoDate.optional() }),
    response: OnlineBeach,
  }),
  book: endpoint({
    method: 'POST',
    path: '/public/segments/beach/:branchId/bookings',
    summary: 'Book and go to pay',
    access: 'public',
    limit: { max: 20, minutes: 10 },
    secret: true,
    params: BranchParams,
    body: OnlineSpotInput,
    response: z.object({ payUrl: z.string() }),
  }),
  status: endpoint({
    method: 'GET',
    path: '/public/segments/beach/:branchId/bookings/:id',
    summary: 'Whether my booking is paid',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    params: z.object({ branchId: Id, id: Id }),
    response: OnlineSpotStatus,
  }),
}

export const hotelApi = {
  beachPage: endpoint({
    method: 'GET',
    path: '/segments/beach-page',
    summary: 'Online booking of sunbeds',
    access: 'segments.hotel',
    scope: 'branch',
    response: BeachPage,
  }),
  saveBeachPage: endpoint({
    method: 'PUT',
    path: '/segments/beach-page',
    summary: 'Switch online booking of sunbeds and passes',
    access: 'segments.setup',
    scope: 'branch',
    body: BeachPage.pick({ online: true, passItemIds: true }),
    response: Ok,
  }),
  settings: endpoint({
    method: 'GET',
    path: '/segments/hotel/settings',
    summary: 'Which hotel system is connected',
    access: 'session',
    scope: 'branch',
    response: HotelSettings,
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/segments/hotel/settings',
    summary: 'Choose the hotel system',
    access: 'segments.setup',
    scope: 'branch',
    // Each is saved by its own control: what is left out stays as it was.
    body: z.object({ provider: HotelProvider.optional(), accountId: Id.nullish() }),
    response: Ok,
  }),
  bookEarlierCharges: endpoint({
    method: 'POST',
    path: '/segments/hotel/account/earlier-charges',
    summary: "Put what was charged before the hotel's account was chosen on it",
    access: 'segments.setup',
    scope: 'branch',
    response: Ok,
  }),
  packages: endpoint({
    method: 'GET',
    path: '/segments/hotel/packages',
    summary: 'Package inclusions',
    access: 'segments.hotel',
    scope: 'branch',
    response: z.array(HotelPackage),
  }),
  savePackage: endpoint({
    method: 'PUT',
    path: '/segments/hotel/packages/:id',
    summary: 'Add or change a package inclusion',
    access: 'segments.setup',
    scope: 'branch',
    params: IdParams,
    body: HotelPackageInput,
    response: Ok,
  }),
  room: endpoint({
    method: 'GET',
    path: '/segments/hotel/rooms/:room',
    summary: 'Who is in a room and what their package still covers',
    access: 'segments.hotel',
    scope: 'branch',
    params: z.object({ room: Room }),
    response: RoomLookup,
  }),
  chargeRoom: endpoint({
    method: 'POST',
    path: '/segments/hotel/checks/:id/room-charge',
    summary: 'Charge a bill to a room',
    access: 'segments.hotel',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: RoomChargeInput,
    response: z.object({ openFils: z.int(), invoiceId: Id.nullable() }),
  }),
  chargePackage: endpoint({
    method: 'POST',
    path: '/segments/hotel/checks/:id/package',
    summary: 'Take what a package covers off a bill',
    access: 'segments.hotel',
    scope: 'branch',
    approval: true,
    params: IdParams,
    body: PackageChargeInput,
    response: z.object({ usedFils: z.int(), openFils: z.int(), invoiceId: Id.nullable() }),
  }),
  postings: endpoint({
    method: 'GET',
    path: '/segments/hotel/postings',
    summary: 'What went to rooms on one day',
    access: 'segments.hotel',
    scope: 'branch',
    query: z.object({ day: IsoDate.optional() }),
    response: z.array(RoomPosting),
  }),
  retryPosting: endpoint({
    method: 'POST',
    path: '/segments/hotel/postings/:id/retry',
    summary: 'Send a failed posting again, or note that it was typed into the hotel system by hand',
    access: 'segments.hotel',
    scope: 'branch',
    params: IdParams,
    body: z.object({ byHand: z.boolean().default(false) }),
    response: Ok,
  }),
  beachDay: endpoint({
    method: 'GET',
    path: '/segments/beach',
    summary: 'The sunbed map of one day with its bookings',
    access: 'segments.hotel',
    scope: 'branch',
    query: z.object({ day: IsoDate.optional() }),
    response: BeachDay,
  }),
  saveSpot: endpoint({
    method: 'PUT',
    path: '/segments/beach/spots/:id',
    summary: 'Add or change a sunbed or cabana',
    access: 'segments.setup',
    scope: 'branch',
    params: IdParams,
    body: SpotInput,
    response: Ok,
  }),
  book: endpoint({
    method: 'PUT',
    path: '/segments/beach/bookings/:id',
    summary: 'Book a sunbed or sell a day pass. It opens a bill to pay at the till',
    access: 'segments.hotel',
    scope: 'branch',
    params: IdParams,
    body: SpotBookingInput,
    response: SpotBooking,
  }),
  setBookingStatus: endpoint({
    method: 'POST',
    path: '/segments/beach/bookings/:id/status',
    summary: 'Guest arrived, or the booking is cancelled',
    access: 'segments.hotel',
    scope: 'branch',
    params: IdParams,
    body: z.object({ status: z.enum(['arrived', 'cancelled']) }),
    response: Ok,
  }),
}
