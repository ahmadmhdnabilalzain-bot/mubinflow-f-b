/** Treat a friend: pay for a dish or a coffee and send it as a link. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { GuestBrand, Id, IsoDate } from '../shared/fields.ts'

// Words from a stranger go out in the restaurant's name, so no web address among them.
const Words = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => !/(https?:|www\.|\b[a-z0-9-]+\.(com|net|org|ae|io|co|link|ly|me)\b)/i.test(v), 'no_links')

const TreatItem = z.object({
  menuItemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int().min(1),
  unitFils: z.int().min(0),
})
export type TreatItem = z.infer<typeof TreatItem>

const Venue = z.object({
  venueName: z.string(),
  venueNameAr: z.string().nullable(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  brand: GuestBrand,
})

export const TreatPage = Venue.extend({
  /** What can be given: dishes of the online menu with one price and nothing to choose. No alcohol or shisha. */
  items: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable(), priceFils: z.int() })),
  /** The last day a treat bought today can be used. Told before paying. */
  usableUntil: IsoDate,
})
export type TreatPage = z.infer<typeof TreatPage>

export const TreatInput = z.object({
  requestId: Id,
  items: z
    .array(z.object({ menuItemId: Id, qty: z.int().min(1).max(10) }))
    .min(1)
    .max(10),
  buyerName: Words(40).min(1),
  friendName: Words(40).min(1),
  note: Words(120).optional(),
  language: z.enum(['en', 'ar']),
})

export const TreatState = z.enum(['waiting', 'failed', 'open', 'used', 'refused', 'expired'])
export type TreatState = z.infer<typeof TreatState>

const About = z.object({
  state: TreatState,
  buyerName: z.string(),
  friendName: z.string(),
  note: z.string().nullable(),
  items: z.array(TreatItem),
  amountFils: z.int(),
  /** What of it is still to be used. */
  leftFils: z.int(),
  usableUntil: IsoDate,
})

/** The buyer's own view, back from paying. */
export const TreatBought = About.extend({
  /** The link to send to the friend, once paid. */
  giftUrl: z.string().nullable(),
})
export type TreatBought = z.infer<typeof TreatBought>

/** What the friend sees behind the link. */
export const TreatGift = Venue.extend({
  ...About.shape,
  /** Shown to staff, who take the treat off the bill. */
  code: z.string(),
})
export type TreatGift = z.infer<typeof TreatGift>

export const TreatSettings = z.object({
  online: z.boolean(),
  /** How many days a treat can be used. */
  days: z.int().min(7).max(180),
})
export type TreatSettings = z.infer<typeof TreatSettings>

export const TreatSettingsView = TreatSettings.extend({
  url: z.string(),
  /** Online payment is set up: without it there is nothing to sell. */
  payable: z.boolean(),
})
export type TreatSettingsView = z.infer<typeof TreatSettingsView>

const BranchParams = z.object({ branchId: Id })
const TreatParams = z.object({ branchId: Id, id: Id })
const GiftParams = z.object({ branchId: Id, token: z.string().min(10).max(100) })
const LOOK = { max: 300, minutes: 10 }
const ACT = { max: 20, minutes: 10 }

export const treatsApi = {
  settings: endpoint({
    method: 'GET',
    path: '/payments/treats',
    summary: 'Whether guests can treat a friend online',
    access: 'payments.manage',
    scope: 'branch',
    response: TreatSettingsView,
  }),
  save: endpoint({
    method: 'PUT',
    path: '/payments/treats',
    summary: 'Switch treats on or off and set how long one lasts',
    access: 'payments.manage',
    scope: 'branch',
    body: TreatSettings,
    response: TreatSettingsView,
  }),
  page: endpoint({
    method: 'GET',
    path: '/public/treats/:branchId',
    summary: 'What can be given as a treat',
    access: 'public',
    limit: LOOK,
    params: BranchParams,
    response: TreatPage,
  }),
  buy: endpoint({
    method: 'POST',
    path: '/public/treats/:branchId',
    summary: 'Pay for a treat',
    access: 'public',
    limit: ACT,
    params: BranchParams,
    body: TreatInput,
    response: z.object({ payUrl: z.string() }),
  }),
  bought: endpoint({
    method: 'GET',
    path: '/public/treats/:branchId/bought/:id',
    summary: 'Whether the treat was paid, and the link to send',
    access: 'public',
    limit: LOOK,
    params: TreatParams,
    response: TreatBought,
  }),
  gift: endpoint({
    method: 'GET',
    path: '/public/treats/:branchId/gift/:token',
    summary: 'A treat as the friend sees it',
    access: 'public',
    limit: LOOK,
    params: GiftParams,
    response: TreatGift,
  }),
  refuse: endpoint({
    method: 'POST',
    path: '/public/treats/:branchId/gift/:token/refuse',
    summary: 'No thank you: the money goes back to who paid',
    access: 'public',
    limit: ACT,
    params: GiftParams,
    response: z.object({ ok: z.literal(true) }),
  }),
}
