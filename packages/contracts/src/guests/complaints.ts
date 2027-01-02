import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { GuestBrand, Id, IdParams, Ok } from '../shared/fields.ts'

/** A complaint followed to the end, and the one question a guest is asked about it. */

export const ComplaintSettings = z.object({
  /** How long the venue gives itself to deal with a complaint. */
  answerHours: z.int().min(1).max(336),
  /** How many days after that the guest is asked whether it was put right. */
  askAfterDays: z.int().min(0).max(30),
})
export type ComplaintSettings = z.infer<typeof ComplaintSettings>

export const ComplaintFigures = z.object({
  open: z.int(),
  overdue: z.int(),
  /** Credit given and other costs of complaints of the last 90 days. */
  costFils: z.int(),
  answered: z.int(),
  putRight: z.int(),
})
export type ComplaintFigures = z.infer<typeof ComplaintFigures>

/** Why a regular stopped coming. */
export const WHY_REASONS = [
  'price',
  'food',
  'service',
  'waiting',
  'moved',
  'elsewhere',
  'busy',
  'other',
] as const
export const WhyReason = z.enum(WHY_REASONS)
export type WhyReason = z.infer<typeof WhyReason>

export const WhyFigures = z.object({
  /** Regulars asked, or whose answer was written down, in the last twelve months. */
  asked: z.int(),
  answered: z.int(),
  /** The most given first. */
  reasons: z.array(z.object({ reason: WhyReason, count: z.int() })),
})
export type WhyFigures = z.infer<typeof WhyFigures>

export const GuestQuestion = z.object({
  venue: z.string(),
  brand: GuestBrand,
  language: z.enum(['en', 'ar']),
  kind: z.enum(['complaint', 'why_left']),
  answered: z.boolean(),
})
export type GuestQuestion = z.infer<typeof GuestQuestion>

const Token = z.object({ token: z.string().min(10).max(60) })

export const complaintsApi = {
  people: endpoint({
    method: 'GET',
    path: '/guests/complaints/people',
    summary: 'Who can be put in charge of a complaint here',
    access: 'guests.view',
    scope: 'branch',
    response: z.array(z.object({ id: Id, name: z.string() })),
  }),
  figures: endpoint({
    method: 'GET',
    path: '/guests/complaints/figures',
    summary: 'Open and late complaints, what they cost and what guests said afterwards',
    access: 'guests.view',
    response: ComplaintFigures,
  }),
  take: endpoint({
    method: 'POST',
    path: '/guests/feedback/:id/charge',
    summary: 'Put one person in charge of a complaint, with a deadline',
    access: 'guests.view',
    params: IdParams,
    body: z.object({ userId: Id, dueAt: z.iso.datetime().optional() }),
    response: Ok,
  }),
  settings: endpoint({
    method: 'GET',
    path: '/guests/settings/complaints',
    summary: 'Deadlines for complaints',
    access: 'guests.view',
    response: ComplaintSettings,
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/guests/settings/complaints',
    summary: 'Change the deadlines for complaints',
    access: 'guests.block',
    wholeCompany: true,
    body: ComplaintSettings,
    response: Ok,
  }),
  askWhy: endpoint({
    method: 'POST',
    path: '/guests/slipping/:id/ask',
    summary: 'Send a missing regular one question: what kept them away',
    access: 'guests.view',
    params: IdParams,
    response: Ok,
  }),
  writeWhy: endpoint({
    method: 'POST',
    path: '/guests/slipping/:id/why',
    summary: 'Write down why a regular stopped coming, as they told it',
    access: 'guests.view',
    params: IdParams,
    body: z.object({ why: WhyReason, comment: z.string().trim().max(500).nullish() }),
    response: Ok,
  }),
  whyFigures: endpoint({
    method: 'GET',
    path: '/guests/why-left',
    summary: 'Why regulars stopped coming, counted',
    access: 'guests.view',
    response: WhyFigures,
  }),
  question: endpoint({
    method: 'GET',
    path: '/guest/question/:token',
    summary: 'The one question a guest was asked',
    access: 'public',
    limit: { max: 60, minutes: 60 },
    params: Token,
    response: GuestQuestion,
  }),
  answer: endpoint({
    method: 'POST',
    path: '/guest/question/:token',
    summary: 'A guest answers it',
    access: 'public',
    limit: { max: 20, minutes: 60 },
    params: Token,
    body: z.object({
      /** For a complaint. */
      answer: z.enum(['yes', 'no']).optional(),
      /** For a regular who stopped coming. */
      why: WhyReason.optional(),
      comment: z.string().trim().max(500).nullish(),
    }),
    response: Ok,
  }),
}
