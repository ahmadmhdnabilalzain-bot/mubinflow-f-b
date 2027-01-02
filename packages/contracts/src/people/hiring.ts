/** Hiring: an opening with a public link, who applied, and turning one of them into a member of staff. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'
import { Job } from './jobs.ts'

export const OpeningInput = z.object({
  title: z.string().trim().min(1).max(120),
  job: Job,
  about: z.string().trim().max(2_000),
  open: z.boolean().default(true),
})

export const Opening = z.object({
  id: Id,
  branchId: Id,
  title: z.string(),
  job: Job,
  about: z.string(),
  open: z.boolean(),
  /** The address to put in an advert or print on a card. */
  url: z.string(),
})
export type Opening = z.infer<typeof Opening>

export const Applicant = z.object({
  id: Id,
  openingId: Id,
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  note: z.string().nullable(),
  at: IsoDateTime,
  status: z.enum(['new', 'declined']),
})
export type Applicant = z.infer<typeof Applicant>

export const Hiring = z.object({
  /** Applicants' details are deleted this long after they applied. */
  keepDays: z.int(),
  openings: z.array(Opening),
  applicants: z.array(Applicant),
})
export type Hiring = z.infer<typeof Hiring>

export const ApplyInput = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(30),
  email: z.email().max(200).optional(),
  note: z.string().trim().max(1_000).optional(),
  /** The applicant has read how long their details are kept. */
  agreed: z.literal(true),
  /** Hidden from people. A filled one is a robot. */
  website: z.string().max(200).optional(),
})

const cloud = { only: 'cloud' as const }

export const hiringApi = {
  hiring: endpoint({
    method: 'GET',
    path: '/people/hiring',
    summary: 'Openings of this branch and who applied',
    access: 'people.manage_staff',
    scope: 'branch',
    ...cloud,
    response: Hiring,
  }),
  saveOpening: endpoint({
    method: 'PUT',
    path: '/people/hiring/openings/:id',
    summary: 'Post or change an opening',
    access: 'people.manage_staff',
    scope: 'branch',
    ...cloud,
    params: IdParams,
    body: OpeningInput,
    response: Ok,
  }),
  saveHiringRules: endpoint({
    method: 'PUT',
    path: '/people/hiring/rules',
    summary: 'How long applicants’ details are kept',
    access: 'people.manage_staff',
    wholeCompany: true,
    ...cloud,
    body: z.object({ keepDays: z.int().min(30).max(730) }),
    response: Ok,
  }),
  declineApplicant: endpoint({
    method: 'POST',
    path: '/people/hiring/applicants/:id/decline',
    summary: 'Say no to an applicant',
    access: 'people.manage_staff',
    scope: 'branch',
    ...cloud,
    params: IdParams,
    response: Ok,
  }),
  forgetApplicant: endpoint({
    method: 'DELETE',
    path: '/people/hiring/applicants/:id',
    summary: 'Delete an applicant’s details now',
    access: 'people.manage_staff',
    scope: 'branch',
    ...cloud,
    params: IdParams,
    response: Ok,
  }),
  hireApplicant: endpoint({
    method: 'POST',
    path: '/people/hiring/applicants/:id/hire',
    summary: 'Make an applicant a member of staff',
    access: 'people.manage_staff',
    scope: 'branch',
    ...cloud,
    params: IdParams,
    body: z.object({ startDate: IsoDate }),
    response: z.object({ staffId: Id }),
  }),
  jobPage: endpoint({
    method: 'GET',
    path: '/public/jobs/:id',
    summary: 'An opening, for somebody who may apply',
    access: 'public',
    limit: { max: 300, minutes: 5 },
    params: IdParams,
    response: z.object({
      company: z.string(),
      branch: z.string(),
      branchAr: z.string().nullable(),
      title: z.string(),
      about: z.string(),
      keepDays: z.int(),
    }),
  }),
  apply: endpoint({
    method: 'POST',
    path: '/public/jobs/:id',
    summary: 'Apply for an opening',
    access: 'public',
    limit: { max: 20, minutes: 60 },
    secret: true,
    params: IdParams,
    body: ApplyInput,
    response: Ok,
  }),
}
