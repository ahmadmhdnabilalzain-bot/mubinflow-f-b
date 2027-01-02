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

export const GuestQuestion = z.object({
  venue: z.string(),
  brand: GuestBrand,
  language: z.enum(['en', 'ar']),
  kind: z.enum(['complaint']),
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
    body: z.object({ answer: z.enum(['yes', 'no']), comment: z.string().trim().max(500).nullish() }),
    response: Ok,
  }),
}
