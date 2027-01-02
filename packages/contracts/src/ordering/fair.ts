import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, Ok } from '../shared/fields.ts'

/**
 * A fair split of one bill: who is at the table, who had what, and what each still pays. Nothing on the bill is
 * moved: each person pays a part of it.
 */

export const FairPerson = z.object({
  id: Id,
  name: z.string().trim().max(40).default(''),
  child: z.boolean().default(false),
  drinks: z.boolean().default(false),
})
export type FairPerson = z.infer<typeof FairPerson>

export const FairPlan = z.object({
  people: z
    .array(FairPerson)
    .min(1)
    .max(30)
    .refine((people) => people.some((p) => !p.child), 'Somebody has to pay'),
  /** By line: who had it. A line not listed goes over the drinkers if it is a drink, else over every adult. */
  sharing: z.record(Id, z.array(Id).max(30)).default({}),
})
export type FairPlan = z.infer<typeof FairPlan>

export const FairSplit = z.object({
  /** Nobody has saved one yet: these are the guests of the table as the till knows them. */
  saved: z.boolean(),
  plan: FairPlan,
  lines: z.array(
    z.object({
      lineId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      qty: z.int(),
      amountFils: z.int(),
      alcohol: z.boolean(),
    }),
  ),
  shares: z.array(z.object({ id: Id, shareFils: z.int(), paidFils: z.int(), dueFils: z.int() })),
  totalFils: z.int(),
  openFils: z.int(),
})
export type FairSplit = z.infer<typeof FairSplit>

const till = { access: 'ordering.take_orders', scope: 'branch' } as const
const guest = { access: 'guest', scope: 'branch' } as const

export const fairSplitApi = {
  read: endpoint({
    method: 'GET',
    path: '/ordering/checks/:id/fair-split',
    summary: 'What each person at the table pays of a bill',
    ...till,
    params: IdParams,
    response: FairSplit,
  }),
  save: endpoint({
    method: 'PUT',
    path: '/ordering/checks/:id/fair-split',
    summary: 'Who is at the table and who had what',
    ...till,
    params: IdParams,
    body: FairPlan,
    response: FairSplit,
  }),
  /** Said before the money is taken, so that a lost answer cannot lose whose it was. */
  whose: endpoint({
    method: 'POST',
    path: '/ordering/checks/:id/fair-split/payments',
    summary: 'Whose share the next payment is',
    ...till,
    params: IdParams,
    body: z.object({ personId: Id, paymentId: Id }),
    response: Ok,
  }),
  guestRead: endpoint({
    method: 'GET',
    path: '/guest/bill-split',
    summary: 'The fair split of the opened bill',
    ...guest,
    limit: { max: 300, minutes: 10 },
    response: FairSplit,
  }),
  guestSave: endpoint({
    method: 'PUT',
    path: '/guest/bill-split',
    summary: 'Say who had what, from a phone',
    ...guest,
    limit: { max: 60, minutes: 10 },
    body: FairPlan,
    response: FairSplit,
  }),
}
