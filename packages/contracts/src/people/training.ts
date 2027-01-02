import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDate, Ok, OptionalText } from '../shared/fields.ts'
import { Job, Person, TrainingCourse } from './jobs.ts'

/** Training records, health cards and who is certified to be in charge of food safety. */

export const TrainingRecord = z.object({
  id: Id,
  course: TrainingCourse,
  provider: z.string().nullable(),
  completedOn: IsoDate.nullable(),
  expiresOn: IsoDate.nullable(),
  expired: z.boolean(),
})
export type TrainingRecord = z.infer<typeof TrainingRecord>

export const TrainingOverview = z.object({
  branches: z.array(
    z.object({
      branchId: Id,
      /** The rules of the emirate ask for a certified person in charge. */
      needsPersonInCharge: z.boolean(),
      certified: z.array(Person.extend({ expiresOn: IsoDate.nullable() })),
    }),
  ),
  staff: z.array(
    Person.extend({
      branchIds: z.array(Id),
      job: Job,
      healthCard: z.object({ expiresOn: IsoDate.nullable(), expired: z.boolean() }).nullable(),
      trainings: z.array(TrainingRecord),
    }),
  ),
  /** How long a certificate of each course usually lasts, in months. Suggested, never imposed. */
  usualMonths: z.array(z.object({ course: TrainingCourse, months: z.int() })),
})
export type TrainingOverview = z.infer<typeof TrainingOverview>

export const TrainingInput = z
  .object({
    course: TrainingCourse,
    provider: OptionalText,
    completedOn: IsoDate,
    expiresOn: IsoDate.nullable().default(null),
    /** Everyone who took this course together. */
    staffIds: z.array(Id).min(1).max(100),
  })
  .refine((t) => !t.expiresOn || t.expiresOn >= t.completedOn, { path: ['expiresOn'], message: 'after_from' })
export type TrainingInput = z.infer<typeof TrainingInput>

export const trainingApi = {
  trainingOverview: endpoint({
    method: 'GET',
    path: '/people/training',
    summary: 'Health cards and training of the team, and who is certified to be in charge',
    access: 'people.view_staff',
    response: TrainingOverview,
  }),
  recordTraining: endpoint({
    method: 'POST',
    path: '/people/training',
    summary: 'Record a course that several people took',
    access: 'people.manage_staff',
    only: 'cloud',
    body: TrainingInput,
    response: Ok,
  }),
}
