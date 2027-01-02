import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'

/** The promise book: "the next dessert is on us", there at the next visit in every branch. */

/** What is still owed, as whoever serves the guest sees it. */
export const OwedPromise = z.object({ id: Id, what: z.string(), validUntil: IsoDate.nullable() })
export type OwedPromise = z.infer<typeof OwedPromise>

export const PromiseEntry = z.object({
  id: Id,
  guestId: Id,
  guestName: z.string(),
  what: z.string(),
  madeAt: IsoDateTime,
  madeBy: z.string(),
  madeAtBranchId: Id,
  validUntil: IsoDate.nullable(),
  /** ran_out: its last day passed and nobody kept or withdrew it. */
  state: z.enum(['open', 'kept', 'withdrawn', 'ran_out']),
  closedAt: IsoDateTime.nullable(),
  closedBy: z.string().nullable(),
  closedAtBranchId: Id.nullable(),
  closedReason: z.string().nullable(),
})
export type PromiseEntry = z.infer<typeof PromiseEntry>

export const PromiseInput = z.object({
  guestId: Id,
  what: z.string().trim().min(3).max(200),
  validUntil: IsoDate.nullish(),
})
export type PromiseInput = z.infer<typeof PromiseInput>

export const promisesApi = {
  list: endpoint({
    method: 'GET',
    path: '/guests/promises',
    summary: 'The promise book',
    access: 'guests.view',
    query: z.object({ show: z.enum(['open', 'closed']).default('open'), guestId: Id.optional() }),
    response: z.array(PromiseEntry),
  }),
  make: endpoint({
    method: 'POST',
    path: '/guests/promises',
    summary: 'Promise a guest something for a next visit',
    access: 'guests.promise',
    scope: 'branch',
    body: PromiseInput,
    response: z.object({ id: Id }),
  }),
  keep: endpoint({
    method: 'POST',
    path: '/guests/promises/:id/keep',
    summary: 'Mark a promise as kept',
    access: 'guests.find',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  withdraw: endpoint({
    method: 'POST',
    path: '/guests/promises/:id/withdraw',
    summary: 'Take a promise back, with the reason',
    access: 'guests.promise',
    scope: 'branch',
    params: IdParams,
    body: z.object({ reason: z.string().trim().min(3).max(200) }),
    response: Ok,
  }),
}
