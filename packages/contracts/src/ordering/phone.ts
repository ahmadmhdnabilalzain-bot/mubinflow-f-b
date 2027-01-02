import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { GuestBrand, Id, IdParams, IsoDateTime, Language, Ok } from '../shared/fields.ts'
import { InvoiceTotals } from '../tax/index.ts'
import { GuestUsual, ShopZone } from './guest.ts'

/** Orders taken by phone, and the bill a caller pays from a link. */

export const PhoneOrderFacts = z.object({
  pickup: z.boolean(),
  delivery: z.boolean(),
  zones: z.array(ShopZone),
  /** How long an order takes now: longer while the kitchen is busy. */
  leadMinutes: z.int(),
  busy: z.boolean(),
  /** What is on the order now. */
  kind: z.enum(['pickup', 'delivery']),
  zone: z.string().nullable(),
  address: z.string().nullable(),
  /** Where this caller had food brought before, newest first. */
  addresses: z.array(z.object({ zone: z.string().nullable(), address: z.string() })),
  usual: GuestUsual.nullable(),
  /** Online payment is set up and a message can reach a phone. */
  canSendLink: z.boolean(),
  /** Areas other branches bring food to, so that a caller from there is taken by the right one. */
  elsewhere: z.array(
    z.object({ branchName: z.string(), branchNameAr: z.string().nullable(), zones: z.array(z.string()) }),
  ),
})
export type PhoneOrderFacts = z.infer<typeof PhoneOrderFacts>

const Text = (max: number) => z.string().trim().max(max)

export const PhoneOrderDetails = z.object({
  name: Text(60),
  phone: Text(30).min(6),
  kind: z.enum(['pickup', 'delivery']),
  zone: Text(60).nullable().default(null),
  address: Text(300).nullable().default(null),
  /** Empty means as soon as possible. */
  at: IsoDateTime.nullable().default(null),
})
export type PhoneOrderDetails = z.input<typeof PhoneOrderDetails>

export const GuestBill = z.object({
  name: z.string(),
  nameAr: z.string().nullable(),
  brand: GuestBrand,
  orderNumber: z.int(),
  lines: z.array(
    z.object({
      name: z.string(),
      nameAr: z.string().nullable(),
      qty: z.int(),
      amountFils: z.int(),
      /** Sold by weight: the quantity is grams. */
      weighed: z.boolean().optional(),
    }),
  ),
  totals: InvoiceTotals,
  openFils: z.int(),
  /** paid also covers an order settled with staff. */
  state: z.enum(['open', 'paid', 'cancelled']),
  /** The kitchen starts once it is paid, which has to happen by then. */
  payBy: IsoDateTime.nullable(),
  dueAt: IsoDateTime.nullable(),
  canPay: z.boolean(),
  receiptToken: z.string().nullable(),
  /** The code of a bill that is too old to pay with. */
  expired: z.boolean().optional(),
  /** The code of one bill rather than of a whole order: a share of it may be paid. */
  oneBill: z.boolean().optional(),
  /** Other ways to pay the venue has switched on beside cards, such as Tabby or Aani. */
  otherWays: z
    .array(
      z.object({
        id: z.string(),
        name: z.object({ en: z.string(), ar: z.string() }),
        asksPhone: z.boolean(),
      }),
    )
    .optional(),
})
export type GuestBill = z.infer<typeof GuestBill>

const staff = { access: 'ordering.take_orders', scope: 'branch' } as const
const TokenParams = z.object({ token: z.string().min(20).max(200) })

export const phoneOrderApi = {
  facts: endpoint({
    method: 'GET',
    path: '/ordering/orders/:id/phone',
    summary: 'What to know while a caller orders',
    ...staff,
    params: IdParams,
    response: PhoneOrderFacts,
  }),
  save: endpoint({
    method: 'PUT',
    path: '/ordering/orders/:id/phone',
    summary: 'Who is calling, pick-up or delivery, where and when',
    ...staff,
    params: IdParams,
    body: PhoneOrderDetails,
    response: Ok,
  }),
  sendPayLink: endpoint({
    method: 'POST',
    path: '/ordering/orders/:id/pay-link',
    summary: 'Send the caller a link to pay',
    ...staff,
    params: IdParams,
    body: z.object({
      language: Language,
      /** Nothing is cooked until it is paid. */
      holdKitchen: z.boolean().default(false),
    }),
    response: Ok,
  }),
  bill: endpoint({
    method: 'GET',
    path: '/guest/bill/:token',
    summary: 'A bill by its private link',
    access: 'public',
    limit: { max: 600, minutes: 10 },
    params: TokenParams,
    response: GuestBill,
  }),
  openBill: endpoint({
    method: 'POST',
    path: '/guest/bill/:token/open',
    summary: 'Start paying a bill from its link',
    access: 'public',
    limit: { max: 60, minutes: 10 },
    secret: true,
    params: TokenParams,
    response: Ok,
  }),
  // A guest's session, so that a branch with its own server gets the request there.
  payBill: endpoint({
    method: 'POST',
    path: '/guest/bill-pay',
    summary: 'Pay the bill that was opened',
    access: 'guest',
    scope: 'branch',
    limit: { max: 30, minutes: 10 },
    secret: true,
    body: z.object({
      tipFils: z.int().min(0).max(100_000).default(0),
      language: Language,
      /** A share of the bill. Left out, or more than what is open, pays all that is open. */
      amountFils: z.int().min(1).max(100_000_000).optional(),
      /** A number this phone made up for itself, so that pressing Pay again finds the same payment page. */
      payer: Id.optional(),
      /** One of otherWays. Left out: the card company. */
      provider: z.string().max(30).optional(),
      /** For a way that asks for it. */
      phone: z.string().max(30).optional(),
      /** A person of the bill's fair split: what they still pay is taken, whatever amountFils says. */
      personId: Id.optional(),
    }),
    response: z.object({ paymentId: Id, payUrl: z.string() }),
  }),
  checkPayment: endpoint({
    method: 'POST',
    path: '/guest/bill-check',
    summary: 'Ask whether a payment from this phone arrived',
    access: 'guest',
    scope: 'branch',
    limit: { max: 600, minutes: 10 },
    body: z.object({ paymentId: Id }),
    response: z.object({
      state: z.enum(['waiting', 'paid', 'failed', 'in_doubt']),
      /** The bill had no room for the money: it is on its way back. */
      returned: z.boolean().optional(),
    }),
  }),
}
