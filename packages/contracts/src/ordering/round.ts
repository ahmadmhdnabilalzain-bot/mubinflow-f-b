/** Office round: one link collects what colleagues want, for one pick-up time. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { GuestBrand, Id, IsoDateTime } from '../shared/fields.ts'
import { GuestGroup } from './guest.ts'

export const RoundPays = z.enum(['each', 'host'])
export type RoundPays = z.infer<typeof RoundPays>

const Venue = z.object({
  venueName: z.string(),
  venueNameAr: z.string().nullable(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  brand: GuestBrand,
})

export const RoundItem = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  priceFils: z.int(),
  /** Size, milk and the like. */
  groups: z.array(GuestGroup),
})
export type RoundItem = z.infer<typeof RoundItem>

export const RoundLine = z.object({
  menuItemId: Id,
  qty: z.int().min(1).max(20),
  options: z.array(Id).max(30).default([]),
})
export type RoundLine = z.infer<typeof RoundLine>

export const RoundStart = z.object({
  requestId: Id,
  name: z.string().trim().min(2).max(30),
  phone: z.string().trim().min(6).max(30),
  pickupAt: IsoDateTime,
  closesAt: IsoDateTime,
  pays: RoundPays,
  language: z.enum(['en', 'ar']),
})

const Round = Venue.extend({
  hostName: z.string(),
  pickupAt: IsoDateTime,
  closesAt: IsoDateTime,
  pays: RoundPays,
  open: z.boolean(),
})

/** One person's choice: to be paid, paid, lapsed unpaid, or waiting for the host to pay for all. */
export const PickState = z.enum(['waiting_for_host', 'to_pay', 'paid', 'lapsed'])
export type PickState = z.infer<typeof PickState>

const Pick = z.object({
  id: Id,
  name: z.string(),
  state: PickState,
  totalFils: z.int(),
  lines: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int() })),
})
export type RoundPick = z.infer<typeof Pick>

/** What a colleague sees: the menu, and their own choice once made. Nothing of anybody else's. */
export const RoundJoin = Round.extend({ items: z.array(RoundItem), mine: Pick.nullable() })
export type RoundJoin = z.infer<typeof RoundJoin>

/** What the host sees: everybody's choice. */
export const RoundHost = Round.extend({
  joinUrl: z.string(),
  picks: z.array(Pick),
  totalFils: z.int(),
  /** Where the host pays for all: whether that is done. */
  paid: z.boolean(),
})
export type RoundHost = z.infer<typeof RoundHost>

const BranchParams = z.object({ branchId: Id })
const TokenParams = z.object({ branchId: Id, token: z.string().min(10).max(100) })
const LOOK = { max: 600, minutes: 10 }
const ACT = { max: 60, minutes: 10 }

export const roundApi = {
  /** Whether rounds are offered, before anybody types anything. */
  offer: endpoint({
    method: 'GET',
    path: '/public/rounds/:branchId',
    summary: 'Whether a group can order together here',
    access: 'public',
    limit: LOOK,
    params: BranchParams,
    response: Venue.extend({ leadMinutes: z.int() }),
  }),
  start: endpoint({
    method: 'POST',
    path: '/public/rounds/:branchId',
    summary: 'Start an office round',
    access: 'public',
    limit: { max: 10, minutes: 10 },
    params: BranchParams,
    body: RoundStart,
    response: z.object({ hostToken: z.string() }),
  }),
  host: endpoint({
    method: 'GET',
    path: '/public/rounds/:branchId/host/:token',
    summary: 'A round as whoever started it sees it',
    access: 'public',
    limit: LOOK,
    params: TokenParams,
    response: RoundHost,
  }),
  join: endpoint({
    method: 'GET',
    path: '/public/rounds/:branchId/join/:token',
    summary: 'A round as a colleague sees it',
    access: 'public',
    limit: LOOK,
    params: TokenParams,
    query: z.object({ pick: Id.optional() }),
    response: RoundJoin,
  }),
  choose: endpoint({
    method: 'POST',
    path: '/public/rounds/:branchId/join/:token',
    summary: 'Choose for the round',
    access: 'public',
    limit: ACT,
    params: TokenParams,
    body: z.object({
      requestId: Id,
      name: z.string().trim().min(2).max(30),
      lines: z.array(RoundLine).min(1).max(10),
    }),
    /** Where each pays their own: the payment page. Null where the host pays. */
    response: z.object({ payUrl: z.string().nullable() }),
  }),
  payAll: endpoint({
    method: 'POST',
    path: '/public/rounds/:branchId/host/:token/pay',
    summary: 'Pay for everybody',
    access: 'public',
    limit: ACT,
    params: TokenParams,
    response: z.object({ payUrl: z.string() }),
  }),
}
