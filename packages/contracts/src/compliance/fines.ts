import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, Name, Ok, OptionalText } from '../shared/fields.ts'

/** The fines book: what, where, how much, until when to pay or object, and what stops the next one. */

const Files = z.array(Id).max(20).default([])

export const FINE_CATEGORIES = [
  'food_safety',
  'licence',
  'municipality',
  'labour',
  'tax',
  'alcohol_shisha',
  'traffic',
  'other',
] as const
export const FineCategory = z.enum(FINE_CATEGORIES)
export type FineCategory = z.infer<typeof FineCategory>

/** Where the money came from. "recorded_already": it is in the books as a cost or a bill, so nothing is booked. */
export const FINE_PAID_FROM = [
  'bank',
  'cash_safe',
  'petty_cash',
  'owner_capital',
  'recorded_already',
] as const
export const FinePaidFrom = z.enum(FINE_PAID_FROM)
export type FinePaidFrom = z.infer<typeof FinePaidFrom>

export const FineInput = z.object({
  /** Who imposed it, as on the notice. */
  authority: Name,
  /** The number on the notice. The same number is never taken twice from one authority. */
  reference: z.string().trim().max(60).nullish(),
  category: FineCategory.default('other'),
  what: z.string().trim().min(1).max(1000),
  /** Where in the venue, or where it happened. */
  place: OptionalText,
  issuedOn: IsoDate,
  amountFils: z.int().positive(),
  payBy: IsoDate.nullish(),
  objectBy: IsoDate.nullish(),
  fileIds: Files,
})
export type FineInput = z.input<typeof FineInput>

/** What can be changed afterwards: the days, the place and what stops the next one. */
export const FineChangeInput = z.object({
  payBy: IsoDate.nullable(),
  objectBy: IsoDate.nullable(),
  place: OptionalText,
  prevention: z.string().trim().max(1000).nullish(),
  preventionUserId: Id.nullable(),
  preventionDue: IsoDate.nullable(),
})
export type FineChangeInput = z.input<typeof FineChangeInput>

export const FineStepInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('objected'), on: IsoDate, note: OptionalText, proofIds: Files }),
  z.object({
    kind: z.literal('decided'),
    on: IsoDate,
    outcome: z.enum(['upheld', 'reduced', 'cancelled']),
    amountFils: z.int().positive().nullish(),
    payBy: IsoDate.nullish(),
    note: OptionalText,
    proofIds: Files,
  }),
  z.object({
    kind: z.literal('paid'),
    on: IsoDate,
    amountFils: z.int().positive(),
    paidFrom: FinePaidFrom,
    reference: z.string().trim().max(60).nullish(),
    note: OptionalText,
    proofIds: Files,
  }),
  z.object({ kind: z.literal('prevented'), on: IsoDate, note: OptionalText, proofIds: Files }),
  /** It was typed by mistake. The record stays and counts for nothing. */
  z.object({
    kind: z.literal('withdrawn'),
    on: IsoDate,
    note: z.string().trim().min(1).max(500),
    proofIds: Files,
  }),
])
export type FineStepInput = z.input<typeof FineStepInput>

export const FineStatus = z.enum(['to_pay', 'objected', 'paid', 'cancelled', 'withdrawn'])
export type FineStatus = z.infer<typeof FineStatus>

export const FineStep = z.object({
  kind: z.enum(['objected', 'decided', 'paid', 'prevented', 'withdrawn']),
  on: IsoDate,
  outcome: z.enum(['upheld', 'reduced', 'cancelled']).nullable(),
  amountFils: z.number().nullable(),
  paidFrom: FinePaidFrom.nullable(),
  reference: z.string().nullable(),
  note: z.string().nullable(),
  proofIds: z.array(Id),
  byName: z.string(),
})
export type FineStep = z.infer<typeof FineStep>

export const Fine = z.object({
  id: Id,
  branchId: Id,
  /** Set when it came from a violation of an inspection visit. */
  visitViolationId: Id.nullable(),
  authority: z.string(),
  reference: z.string().nullable(),
  category: FineCategory,
  what: z.string(),
  place: z.string().nullable(),
  issuedOn: IsoDate,
  /** What is owed now, after any decision on an objection. */
  amountFils: z.number(),
  originalFils: z.number(),
  payBy: IsoDate.nullable(),
  objectBy: IsoDate.nullable(),
  status: FineStatus,
  overdue: z.boolean(),
  /** Days until the next day that matters: to object, else to pay. Null when nothing waits. */
  daysLeft: z.number().nullable(),
  next: z.enum(['object_or_pay', 'pay', 'await_decision']).nullable(),
  fileIds: z.array(Id),
  prevention: z.string().nullable(),
  preventionUserId: Id.nullable(),
  preventionUserName: z.string().nullable(),
  preventionDue: IsoDate.nullable(),
  preventionDone: z.boolean(),
  /** Earlier fines of the same kind at this branch in the twelve months before. */
  earlierSameKind: z.number(),
  steps: z.array(FineStep),
})
export type Fine = z.infer<typeof Fine>

export const FinesBook = z.object({
  /** Fines that wait for money or an answer. */
  openFils: z.number(),
  overdueCount: z.number(),
  /** Paid in the twelve months before today. */
  paidYearFils: z.number(),
  fines: z.array(Fine),
  people: z.array(z.object({ id: Id, name: z.string() })),
})
export type FinesBook = z.infer<typeof FinesBook>

const View = 'compliance.view'
const Manage = 'compliance.manage'

export const finesApi = {
  book: endpoint({
    method: 'GET',
    path: '/compliance/fines',
    summary: 'Every fine of every branch the person may see, with its days and what stops the next one',
    access: View,
    response: FinesBook,
  }),
  add: endpoint({
    method: 'POST',
    path: '/compliance/fines',
    summary: 'Write a fine into the book',
    access: Manage,
    scope: 'branch',
    body: FineInput,
    response: z.object({ id: Id }),
  }),
  change: endpoint({
    method: 'PUT',
    path: '/compliance/fines/:id',
    summary: 'Change the days, the place or what stops the next one',
    access: Manage,
    scope: 'branch',
    params: IdParams,
    body: FineChangeInput,
    response: Ok,
  }),
  step: endpoint({
    method: 'POST',
    path: '/compliance/fines/:id/steps',
    summary: 'Record an objection, its answer, the payment, what was done or a withdrawal',
    access: Manage,
    scope: 'branch',
    params: IdParams,
    body: FineStepInput,
    response: Ok,
  }),
}
