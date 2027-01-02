import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import {
  GuestBrand,
  Id,
  IsoDate,
  inEitherLanguage,
  Language,
  Name,
  NameInEitherLanguage,
  Ok,
} from '../shared/fields.ts'

/* Entry tickets and experiences sold from the venue's own page. */

export const TicketTierInput = inEitherLanguage(
  z.object({
    id: Id,
    name: NameInEitherLanguage,
    nameAr: z.string().trim().max(120).nullish(),
    /** One ticket, as on the menu: the venue's charges and VAT as its prices carry them. */
    priceFils: z.int().min(100).max(10_000_000),
    places: z.int().min(1).max(100_000),
  }),
)
export type TicketTierInput = z.input<typeof TicketTierInput>

export const TicketSale = z.object({
  online: z.boolean(),
  /** In the order guests see them. */
  tiers: z.array(
    z.object({
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      priceFils: z.int(),
      places: z.int(),
      /** People holding or paying for a ticket of this kind. */
      taken: z.int(),
    }),
  ),
  /** The page guests buy on. */
  url: z.string(),
  /** Whether a payment company is set up to take money online. */
  payable: z.boolean(),
})
export type TicketSale = z.infer<typeof TicketSale>

export const MAX_PER_ORDER = 10

export const TicketPage = z.object({
  venueName: z.string(),
  venueNameAr: z.string().nullable(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  brand: GuestBrand,
  events: z.array(
    z.object({
      id: Id,
      date: IsoDate,
      name: z.string(),
      nameAr: z.string().nullable(),
      doorsAt: z.string(),
      minAge: z.int().nullable(),
      /** The number of the night's ticketing or event permit. */
      permitNumber: z.string().nullable(),
      tiers: z.array(
        z.object({
          id: Id,
          name: z.string(),
          nameAr: z.string().nullable(),
          /** What one ticket costs to pay, everything in. */
          priceFils: z.int(),
          /** How many more one order can still take. Nothing when sold out. */
          left: z.int(),
        }),
      ),
    }),
  ),
})
export type TicketPage = z.infer<typeof TicketPage>

export const TicketOrderInput = z.object({
  /** Made by the guest's page, so that sending twice buys once. */
  requestId: Id,
  eventId: Id,
  tierId: Id,
  people: z.int().min(1).max(MAX_PER_ORDER),
  name: Name,
  phone: z.string().trim().min(6).max(30),
  /** They say they are old enough for this night. The door still checks. */
  ofAge: z.literal(true),
  language: Language,
})
export type TicketOrderInput = z.input<typeof TicketOrderInput>

export const TicketStatus = z.object({
  status: z.enum(['waiting', 'paid', 'cancelled']),
  name: z.string(),
  people: z.int(),
  date: IsoDate,
  doorsAt: z.string(),
  eventName: z.string(),
  eventNameAr: z.string().nullable(),
  tierName: z.string(),
  tierNameAr: z.string().nullable(),
  /** Shown at the door, as a code to scan. Only once it is paid. */
  code: z.string().nullable(),
})
export type TicketStatus = z.infer<typeof TicketStatus>

const branch = { scope: 'branch' } as const
const manage = { access: 'nightlife.manage', ...branch } as const
const EventParams = z.object({ id: Id })
const BranchParams = z.object({ branchId: Id })

export const ticketsApi = {
  sale: endpoint({
    method: 'GET',
    path: '/nightlife/events/:id/sale',
    summary: 'How the tickets of a night are sold online',
    ...manage,
    params: EventParams,
    response: TicketSale,
  }),
  saveSale: endpoint({
    method: 'PUT',
    path: '/nightlife/events/:id/sale',
    summary: 'Set the kinds of ticket of a night and whether they are sold online',
    ...manage,
    params: EventParams,
    body: z.object({ online: z.boolean(), tiers: z.array(TicketTierInput).max(12) }),
    response: Ok,
  }),
  find: endpoint({
    method: 'GET',
    path: '/nightlife/events/:id/ticket',
    summary: 'The ticket behind a scanned code',
    access: 'nightlife.door',
    ...branch,
    params: EventParams,
    query: z.object({ code: z.string().trim().min(6).max(20) }),
    response: z.object({ entryId: Id }),
  }),
}

export const ticketsPublicApi = {
  page: endpoint({
    method: 'GET',
    path: '/public/nightlife/:branchId',
    summary: 'The nights with tickets on sale',
    access: 'public',
    limit: { max: 120, minutes: 10 },
    params: BranchParams,
    response: TicketPage,
  }),
  buy: endpoint({
    method: 'POST',
    path: '/public/nightlife/:branchId/orders',
    summary: 'Take tickets and go to pay',
    access: 'public',
    limit: { max: 20, minutes: 10 },
    secret: true,
    params: BranchParams,
    body: TicketOrderInput,
    response: z.object({ payUrl: z.string() }),
  }),
  status: endpoint({
    method: 'GET',
    path: '/public/nightlife/:branchId/orders/:id',
    summary: 'Whether my tickets are paid, with the code for the door',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    secret: true,
    params: z.object({ branchId: Id, id: Id }),
    response: TicketStatus,
  }),
}
