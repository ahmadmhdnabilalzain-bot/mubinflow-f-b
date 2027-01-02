/**
 * Public contract of the guest's own account with a venue company: sign-in by a code to the mobile, no password.
 * It is separate from the management's sign-in and shows only that company's records.
 */
import { z } from 'zod'
import { LoyaltyState } from '../guests/index.ts'
import { GuestNeed, ReservationStatus } from '../reservations/index.ts'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDateTime, Language } from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'

const SlugParams = z.object({ slug: z.string().max(40) })
/** The sign-in of this browser, kept by the page and sent with every request. */
const Session = z.object({ session: z.string().max(200) })

export const AccountBooking = z.object({
  manageToken: z.string(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  at: IsoDateTime,
  partySize: z.int(),
  status: ReservationStatus,
})
export type AccountBooking = z.infer<typeof AccountBooking>

export const AccountReceipt = z.object({
  token: z.string(),
  number: z.string(),
  issuedAt: IsoDateTime,
  totalFils: z.int(),
})
export type AccountReceipt = z.infer<typeof AccountReceipt>

export const GuestAccount = z.object({
  name: z.string(),
  phone: z.string(),
  language: Language,
  /** Warned about wherever the venue serves this guest. */
  allergies: z.array(Allergen),
  loyalty: LoyaltyState,
  bookings: z.array(AccountBooking),
  receipts: z.array(AccountReceipt),
})
export type GuestAccount = z.infer<typeof GuestAccount>

/** What a form or the menu can be filled in with, once the guest is signed in. */
export const GuestPrefill = z.object({
  name: z.string(),
  phone: z.string(),
  allergies: z.array(Allergen),
  /** What they said they need the last time they booked. */
  needs: z.array(GuestNeed).default([]),
})
export type GuestPrefill = z.infer<typeof GuestPrefill>

const SEND = { max: 20, minutes: 10 }
const USE = { max: 300, minutes: 5 }

export const guestAccountApi = {
  prefill: endpoint({
    method: 'POST',
    path: '/my-at/:branchId',
    summary: 'A signed-in guest fills in the booking page or the shop of a branch',
    access: 'public',
    limit: { max: 300, minutes: 5 },
    params: z.object({ branchId: Id }),
    body: Session,
    response: GuestPrefill,
  }),
  sendCode: endpoint({
    method: 'POST',
    path: '/my/:slug/code',
    summary: 'A guest asks for a sign-in code',
    access: 'public',
    limit: SEND,
    params: SlugParams,
    body: z.object({ phone: z.string().trim().min(5).max(30), language: Language }),
    // testCode only with the built-in test sender of a test system.
    response: z.object({ attempt: Id, testCode: z.string().optional() }),
  }),
  signIn: endpoint({
    method: 'POST',
    path: '/my/:slug/sign-in',
    summary: 'A guest signs in with the code',
    access: 'public',
    limit: SEND,
    secret: true,
    params: SlugParams,
    body: z.object({ attempt: Id, code: z.string().max(12), name: z.string().trim().max(120) }),
    /** Null: the code is wrong, used or too old. */
    response: z.object({ session: z.string().nullable() }),
  }),
  read: endpoint({
    method: 'POST',
    path: '/my/:slug',
    summary: 'A signed-in guest sees their account',
    access: 'public',
    limit: USE,
    params: SlugParams,
    body: Session,
    response: GuestAccount,
  }),
  save: endpoint({
    method: 'PUT',
    path: '/my/:slug',
    summary: 'A signed-in guest changes their name or language',
    access: 'public',
    limit: USE,
    params: SlugParams,
    body: Session.extend({ name: z.string().trim().min(1).max(120), language: Language }),
    response: z.object({ ok: z.literal(true) }),
  }),
  download: endpoint({
    method: 'POST',
    path: '/my/:slug/data',
    summary: 'A guest downloads everything kept about them',
    access: 'public',
    limit: { max: 10, minutes: 10 },
    params: SlugParams,
    body: Session,
    response: z.record(z.string(), z.unknown()),
  }),
  erase: endpoint({
    method: 'POST',
    path: '/my/:slug/erase',
    summary: 'A guest has their data deleted. Invoices stay',
    access: 'public',
    limit: { max: 10, minutes: 10 },
    params: SlugParams,
    body: Session,
    response: z.object({ ok: z.literal(true) }),
  }),
  allergies: endpoint({
    method: 'PUT',
    path: '/my/:slug/allergies',
    summary: 'A guest says what they must not eat, and agrees that it is kept',
    access: 'public',
    limit: USE,
    params: SlugParams,
    // An empty list takes them off and withdraws the consent.
    body: Session.extend({ allergies: z.array(Allergen).max(20), consent: z.boolean() }),
    response: z.object({ ok: z.literal(true) }),
  }),
  signOut: endpoint({
    method: 'POST',
    path: '/my/:slug/sign-out',
    summary: 'A guest signs out, here or on every phone',
    access: 'public',
    limit: USE,
    params: SlugParams,
    body: Session.extend({ everywhere: z.boolean() }),
    response: z.object({ ok: z.literal(true) }),
  }),
}
