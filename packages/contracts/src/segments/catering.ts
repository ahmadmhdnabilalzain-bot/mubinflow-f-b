import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import {
  Emirate,
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  Language,
  Name,
  Ok,
  OptionalText,
} from '../shared/fields.ts'

/** Catering: inquiry, quotation, plan and invoices in parts. */

export const EVENT_STATUSES = ['inquiry', 'quoted', 'accepted', 'done', 'cancelled'] as const
export const EventStatus = z.enum(EVENT_STATUSES)
export type EventStatus = z.infer<typeof EventStatus>

export const QUOTE_LINE_KINDS = ['per_head', 'fixed', 'hire'] as const
export const QuoteLineKind = z.enum(QUOTE_LINE_KINDS)
export type QuoteLineKind = z.infer<typeof QuoteLineKind>

export const QuoteLine = z.object({
  id: Id,
  kind: QuoteLineKind,
  name: Name,
  nameAr: OptionalText,
  menuItemId: Id.nullish(),
  /** Per person for per_head, per piece for hire, the whole price for fixed. VAT included. */
  unitFils: z.int().min(0).max(100_000_000),
  /** Ignored for per_head, where it is the number of guests. */
  qty: z.int().min(1).max(100_000).default(1),
})
export type QuoteLine = z.infer<typeof QuoteLine>

const Guests = z.int().min(1).max(100_000)

export const QuoteInput = z.object({
  /** Made by the screen: sent again, no second version is made. */
  id: Id,
  guests: Guests,
  lines: z.array(QuoteLine).min(1).max(100),
  depositBp: z.int().min(0).max(10_000).default(5_000),
  validUntil: IsoDate.nullish(),
  note: z.string().trim().max(2000).nullish(),
})

export const Quote = z.object({
  id: Id,
  version: z.int(),
  guests: z.int(),
  lines: z.array(QuoteLine),
  depositBp: z.int(),
  depositFils: z.int(),
  totalFils: z.int(),
  validUntil: IsoDate.nullable(),
  note: z.string().nullable(),
  createdAt: IsoDateTime,
  createdBy: z.string(),
})
export type Quote = z.infer<typeof Quote>

export const CateringEventInput = z.object({
  title: Name,
  clientName: Name,
  phone: OptionalText,
  email: z.email().nullish().or(z.literal('')),
  /** For a business client. */
  trn: z
    .string()
    .trim()
    .regex(/^(1\d{13}3)?$/, '15 digits, starting with 1 and ending with 3')
    .nullish(),
  address: OptionalText,
  emirate: Emirate.nullish().or(z.literal('')),
  day: IsoDate,
  startTime: z.string().trim().max(20).nullish(),
  place: OptionalText,
  /** A room or area of the venue, held for this event. */
  areaId: Id.nullish(),
  endTime: z.string().trim().max(20).nullish(),
  guests: Guests,
  note: z.string().trim().max(2000).nullish(),
})
export type CateringEventInput = z.input<typeof CateringEventInput>

export const PlanItem = z.object({
  id: Id,
  kind: z.enum(['pick', 'hire']),
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int(),
  supplier: z.string().nullable(),
  /** Loaded, or for hired things: given back. */
  done: z.boolean(),
})
export type PlanItem = z.infer<typeof PlanItem>

export const PlanItemInput = z.object({
  kind: z.enum(['pick', 'hire']),
  name: Name,
  qty: z.int().min(1).max(100_000),
  supplier: OptionalText,
  done: z.boolean().default(false),
})

export const EventInvoice = z.object({
  id: Id,
  kind: z.enum(['deposit', 'progress', 'final']),
  invoiceId: Id,
  invoiceNumber: z.string(),
  totalFils: z.int(),
  creditedFils: z.int(),
  method: z.enum(['cash', 'card', 'bank_transfer', 'deposit']),
  at: IsoDateTime,
})

export const CateringEvent = z.object({
  id: Id,
  number: z.int(),
  status: EventStatus,
  title: z.string(),
  clientName: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  trn: z.string().nullable(),
  address: z.string().nullable(),
  emirate: Emirate.nullable(),
  day: IsoDate,
  startTime: z.string().nullable(),
  place: z.string().nullable(),
  /** In the venue itself, not catering away from it. */
  atVenue: z.boolean(),
  areaId: Id.nullable(),
  endTime: z.string().nullable(),
  guests: z.int(),
  note: z.string().nullable(),
  acceptedVersion: z.int().nullable(),
  /** Of the accepted quote, or else of the newest. */
  totalFils: z.int().nullable(),
  /** Invoiced and not credited again. */
  paidFils: z.int(),
  /** Taken off by credit notes with no money given back. Not owed any more. */
  writtenOffFils: z.int(),
})
export type CateringEvent = z.infer<typeof CateringEvent>

export const QuoteSend = z.object({
  id: Id,
  version: z.int(),
  channel: z.enum(['email', 'whatsapp']),
  recipient: z.string(),
  status: z.enum(['queued', 'sent', 'failed']),
  problem: z.string().nullable(),
  at: IsoDateTime,
})

export const CateringDetail = CateringEvent.extend({
  quotes: z.array(Quote),
  plan: z.array(PlanItem),
  invoices: z.array(EventInvoice),
  sends: z.array(QuoteSend),
  /** What is connected, so that only ways that work are offered. */
  canSend: z.object({ email: z.boolean(), whatsapp: z.boolean() }),
  /** Who accepted on the client's page, when the client did it themselves. */
  acceptedBy: z.string().nullable(),
})
export type CateringDetail = z.infer<typeof CateringDetail>

export const CateringCosts = z.object({
  /** What the dishes of the quotation take from the store room, by their recipes. */
  ingredients: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: z.string(),
      /** Milli base units: 1500 g of rice is 1500000. */
      qty: z.int(),
    }),
  ),
  dishesWithoutRecipe: z.int(),
  goodsTakenAt: IsoDateTime.nullable(),
  /** The quotation without VAT. */
  netSalesFils: z.int(),
  /** Expected until the goods leave stock, actual afterwards. */
  ingredientCostFils: z.int(),
  costIncomplete: z.boolean(),
  /** Hired things, extra staff, transport: typed in. */
  otherCostFils: z.int(),
  profitFils: z.int(),
})
export type CateringCosts = z.infer<typeof CateringCosts>

export const PartPaymentInput = z.object({
  /** Made by the screen. The same id again takes nothing. */
  paymentId: Id,
  method: z.enum(['cash', 'card', 'bank_transfer']),
  amountFils: z.int().min(1).max(1_000_000_000),
})

/** What a client sees on their own page. */
export const ClientQuote = z.object({
  company: z.string(),
  branch: z.string(),
  title: z.string(),
  clientName: z.string(),
  day: IsoDate,
  startTime: z.string().nullable(),
  place: z.string().nullable(),
  guests: z.int(),
  number: z.int(),
  version: z.int(),
  lines: z.array(
    z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int(), unitFils: z.int() }),
  ),
  totalFils: z.int(),
  depositFils: z.int(),
  validUntil: IsoDate.nullable(),
  note: z.string().nullable(),
  /** open: can be accepted. replaced: a newer version exists. */
  state: z.enum(['open', 'accepted', 'replaced', 'expired', 'closed']),
  paidFils: z.int().default(0),
  /** The rest of the deposit can be paid online. */
  canPay: z.boolean().default(false),
})
export type ClientQuote = z.infer<typeof ClientQuote>

const ClientParams = z.object({ branchId: Id, token: z.string().max(100) })

export const cateringPublicApi = {
  pay: endpoint({
    method: 'POST',
    path: '/public/segments/quote/:branchId/:token/pay',
    summary: 'The client pays the deposit',
    access: 'public',
    limit: { max: 20, minutes: 60 },
    params: ClientParams,
    body: z.object({ language: Language }),
    response: z.object({ payUrl: z.string() }),
  }),
  quote: endpoint({
    method: 'GET',
    path: '/public/segments/quote/:branchId/:token',
    summary: 'A quotation, for the client it was sent to',
    access: 'public',
    limit: { max: 60, minutes: 10 },
    params: ClientParams,
    response: ClientQuote,
  }),
  accept: endpoint({
    method: 'POST',
    path: '/public/segments/quote/:branchId/:token/accept',
    summary: 'The client accepts the quotation',
    access: 'public',
    limit: { max: 20, minutes: 10 },
    params: ClientParams,
    body: z.object({ name: Name }),
    response: ClientQuote,
  }),
}

/** The same work for catering away from the venue and for private events in it, each behind its own part of a plan. */
const eventEndpoints = (base: string) => ({
  send: endpoint({
    method: 'POST',
    path: `${base}/events/:id/send`,
    summary: 'Send the newest quotation to the client with a page where it can be accepted',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    body: z.object({ channel: z.enum(['email', 'whatsapp']), language: z.enum(['en', 'ar']) }),
    response: CateringDetail,
  }),
  events: endpoint({
    method: 'GET',
    path: `${base}/events`,
    summary: 'Inquiries and events, soonest first',
    access: 'segments.catering',
    scope: 'branch',
    query: z.object({ which: z.enum(['open', 'past']).default('open') }),
    response: z.array(CateringEvent),
  }),
  event: endpoint({
    method: 'GET',
    path: `${base}/events/:id`,
    summary: 'One event with its quotations, plan and invoices',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    response: CateringDetail,
  }),
  saveEvent: endpoint({
    method: 'PUT',
    path: `${base}/events/:id`,
    summary: 'Note an inquiry or change the event',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    body: CateringEventInput,
    response: CateringDetail,
  }),
  addQuote: endpoint({
    method: 'POST',
    path: `${base}/events/:id/quotes`,
    summary: 'A new version of the quotation',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    body: QuoteInput,
    response: CateringDetail,
  }),
  accept: endpoint({
    method: 'POST',
    path: `${base}/events/:id/accept`,
    summary: 'The client accepted one version',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    /** confirmExpired: somebody agreed to hold to a quotation whose "valid until" day has passed. */
    body: z.object({ version: z.int().min(1), confirmExpired: z.boolean().default(false) }),
    response: CateringDetail,
  }),
  setStatus: endpoint({
    method: 'POST',
    path: `${base}/events/:id/status`,
    summary: 'The event took place, or was called off',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    body: z.object({ status: z.enum(['done', 'cancelled']) }),
    response: CateringDetail,
  }),
  takePayment: endpoint({
    method: 'POST',
    path: `${base}/events/:id/payments`,
    summary: 'Money received: issues the tax invoice for this part. All that is left makes the final invoice',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    body: PartPaymentInput,
    response: CateringDetail,
  }),
  planFromQuote: endpoint({
    method: 'POST',
    path: `${base}/events/:id/plan`,
    summary: 'Fill the pick list and hire list from the accepted quotation',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    response: CateringDetail,
  }),
  saveItem: endpoint({
    method: 'PUT',
    path: `${base}/events/:eventId/items/:id`,
    summary: 'Add or change a line of the event plan',
    access: 'segments.catering',
    scope: 'branch',
    params: z.object({ eventId: Id, id: Id }),
    body: PlanItemInput,
    response: Ok,
  }),
  removeItem: endpoint({
    method: 'DELETE',
    path: `${base}/events/:eventId/items/:id`,
    summary: 'Take a line off the event plan',
    access: 'segments.catering',
    scope: 'branch',
    params: z.object({ eventId: Id, id: Id }),
    response: Ok,
  }),
  costs: endpoint({
    method: 'GET',
    path: `${base}/events/:id/costs`,
    summary: 'Ingredients of an event, what it costs and what it earns',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    response: CateringCosts,
  }),
  takeGoods: endpoint({
    method: 'POST',
    path: `${base}/events/:id/goods`,
    summary: 'The goods leave the store room for this event',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    response: CateringCosts,
  }),
  setOtherCost: endpoint({
    method: 'PUT',
    path: `${base}/events/:id/other-cost`,
    summary: 'What the event costs besides ingredients',
    access: 'segments.catering',
    scope: 'branch',
    params: IdParams,
    body: z.object({ otherCostFils: z.int().min(0).max(1_000_000_000) }),
    response: CateringCosts,
  }),
})

export const cateringApi = eventEndpoints('/segments/catering')
export const privateEventsApi = eventEndpoints('/segments/private-events')
export type EventsApi = typeof cateringApi
