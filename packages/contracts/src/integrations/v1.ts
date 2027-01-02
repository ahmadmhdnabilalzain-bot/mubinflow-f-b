/**
 * The public API, version 1: what other people's software sees. These shapes are a promise to it, so they are written
 * out here and not taken from the screens' contracts. Within version 1 fields are only ever added.
 *
 * Money is whole fils (AED 1 = 100). Quantities are thousandths (1 = 1000). Times are ISO 8601, days are business days.
 */
import { z } from 'zod'

/** What a key may do. Each is given on its own; reading never includes writing. */
export const API_SCOPES = [
  'menu.read',
  'menu.write',
  'orders.read',
  'orders.write',
  'invoices.read',
  'payments.read',
  'stock.read',
  'guests.read',
] as const
export const ApiScope = z.enum(API_SCOPES)
export type ApiScope = z.infer<typeof ApiScope>

const Id = z.uuid().toLowerCase()
const Day = z.iso.date()
const Time = z.iso.datetime({ offset: true })
const Names = { name: z.string(), nameAr: z.string().nullable() }

/** At most 31 business days at a time. */
export const V1Days = z.object({ from: Day, to: Day })

export const V1Key = z.object({
  name: z.string(),
  branch: z.object({ id: Id, ...Names }),
  scopes: z.array(ApiScope),
  sandbox: z.boolean(),
  expiresAt: Time.nullable(),
})

export const V1Menu = z.object({
  sections: z.array(z.object({ ...Names, itemIds: z.array(Id) })),
  items: z.array(
    z.object({
      id: Id,
      ...Names,
      priceFils: z.int(),
      soldOut: z.boolean(),
      allergens: z.array(z.string()),
      containsAlcohol: z.boolean(),
      options: z.array(
        z.object({
          id: Id,
          ...Names,
          min: z.int(),
          max: z.int(),
          choices: z.array(z.object({ id: Id, ...Names, priceFils: z.int() })),
        }),
      ),
    }),
  ),
})

export const V1Availability = z.object({ available: z.boolean() })

export const V1Order = z.object({
  id: Id,
  number: z.int(),
  businessDay: Day,
  channel: z.string(),
  status: z.enum(['open', 'closed', 'cancelled']),
  openedAt: Time,
  totalFils: z.int(),
  lines: z.array(
    z.object({ itemId: Id.nullable(), ...Names, qty: z.int(), amountFils: z.int(), sent: z.boolean() }),
  ),
})

export const V1NewOrder = z.object({
  /** The caller's own number for it. Sending the same one again gives the first order back. */
  reference: z.string().trim().min(1).max(60),
  customerName: z.string().trim().min(1).max(120).optional(),
  note: z.string().trim().max(500).optional(),
  lines: z
    .array(
      z.object({
        itemId: Id,
        /** Whole portions. */
        qty: z.int().min(1).max(99),
        choiceIds: z.array(Id).max(30).default([]),
        note: z.string().trim().max(200).optional(),
      }),
    )
    .min(1)
    .max(50),
})

export const V1Invoice = z.object({
  id: Id,
  number: z.string(),
  type: z.enum(['invoice', 'credit_note']),
  businessDay: Day,
  issuedAt: Time,
  orderId: Id.nullable(),
  netFils: z.int(),
  vatFils: z.int(),
  totalFils: z.int(),
})

export const V1Payment = z.object({
  id: Id,
  businessDay: Day,
  takenAt: Time,
  method: z.string(),
  purpose: z.string(),
  amountFils: z.int(),
  tipFils: z.int(),
  orderId: Id.nullable(),
})

export const V1StockLevel = z.object({
  id: Id,
  ...Names,
  unit: z.string(),
  onHandQty: z.int(),
  low: z.boolean(),
})

export const V1Guest = z.object({
  id: Id,
  name: z.string(),
  regularNumber: z.string(),
  vip: z.boolean(),
  visits: z.int(),
})

const route = <T extends object>(r: T) => r

/** Every address of version 1, under /api/v1. The description at /api/v1/openapi.json is made from this. */
export const publicV1 = {
  key: route({
    method: 'GET' as const,
    path: '/v1',
    scope: null,
    summary: 'What this key may do',
    response: V1Key,
  }),
  menu: route({
    method: 'GET' as const,
    path: '/v1/menu',
    scope: 'menu.read' as const,
    summary: 'What the branch sells now, with prices and what is sold out',
    response: V1Menu,
  }),
  setAvailability: route({
    method: 'PUT' as const,
    path: '/v1/menu/items/:id/availability',
    scope: 'menu.write' as const,
    summary: 'Mark a dish sold out for the rest of the business day, or make it available again',
    body: V1Availability,
    response: V1Availability,
  }),
  orders: route({
    method: 'GET' as const,
    path: '/v1/orders',
    scope: 'orders.read' as const,
    summary: 'Orders of some business days',
    query: V1Days,
    response: z.object({ orders: z.array(V1Order) }),
  }),
  order: route({
    method: 'GET' as const,
    path: '/v1/orders/:id',
    scope: 'orders.read' as const,
    summary: 'One order',
    response: V1Order,
  }),
  createOrder: route({
    method: 'POST' as const,
    path: '/v1/orders',
    scope: 'orders.write' as const,
    summary: 'Put an order on the till, priced from the menu. The staff send it to the kitchen',
    body: V1NewOrder,
    response: V1Order,
  }),
  invoices: route({
    method: 'GET' as const,
    path: '/v1/invoices',
    scope: 'invoices.read' as const,
    summary: 'Invoices and credit notes of some business days',
    query: V1Days,
    response: z.object({ invoices: z.array(V1Invoice) }),
  }),
  payments: route({
    method: 'GET' as const,
    path: '/v1/payments',
    scope: 'payments.read' as const,
    summary: 'Money taken on some business days',
    query: V1Days,
    response: z.object({ payments: z.array(V1Payment) }),
  }),
  stock: route({
    method: 'GET' as const,
    path: '/v1/stock',
    scope: 'stock.read' as const,
    summary: 'What is on the shelves, without costs',
    response: z.object({ levels: z.array(V1StockLevel) }),
  }),
  guests: route({
    method: 'GET' as const,
    path: '/v1/guests',
    scope: 'guests.read' as const,
    summary: 'Find a guest by phone number or regular number',
    // A number only: a search by name would let a key read out the guest book letter by letter.
    query: z.object({
      search: z
        .string()
        .trim()
        .regex(/^\+?[\d ]{4,20}$/),
    }),
    response: z.object({ guests: z.array(V1Guest) }),
  }),
}

export type PublicV1 = typeof publicV1
