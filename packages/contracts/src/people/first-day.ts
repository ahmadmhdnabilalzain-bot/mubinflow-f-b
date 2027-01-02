/** A new colleague's first shift: short tasks, some on the practice till, signed off by a manager. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'
import { Job, Person } from './jobs.ts'

export const FIRST_DAY_TASKS = [
  'clock',
  'safety',
  'hygiene',
  'allergy',
  'team',
  'kitchen_screen',
  'date_labels',
  'practice_order',
  'practice_send',
  'practice_pay',
] as const
export const FirstDayTask = z.enum(FIRST_DAY_TASKS)
export type FirstDayTask = z.infer<typeof FirstDayTask>

export const FirstDay = z.object({
  id: Id,
  staff: Person,
  startedAt: IsoDateTime,
  startedBy: z.string(),
  tasks: z.array(
    z.object({
      key: FirstDayTask,
      /** `tick` is confirmed by a person; the others are seen by the system. */
      how: z.enum(['tick', 'clock', 'till']),
      done: z.boolean(),
    }),
  ),
  signed: z.object({ by: z.string(), at: IsoDateTime }).nullable(),
})
export type FirstDay = z.infer<typeof FirstDay>

export const firstDayApi = {
  myFirstDay: endpoint({
    method: 'GET',
    path: '/people/me/first-day',
    summary: 'My first-shift tasks, until a manager has signed them',
    access: 'people.self',
    scope: 'branch',
    response: z.object({ firstDay: FirstDay.nullable() }),
  }),
  tickFirstDay: endpoint({
    method: 'POST',
    path: '/people/me/first-day/:id/tick',
    summary: 'Confirm one first-shift task',
    access: 'people.self',
    scope: 'branch',
    params: IdParams,
    body: z.object({ task: FirstDayTask }),
    response: Ok,
  }),
  firstDays: endpoint({
    method: 'GET',
    path: '/people/first-days',
    summary: 'First shifts of the branch, and new people who have none yet',
    access: 'people.manage_tasks',
    scope: 'branch',
    response: z.object({
      items: z.array(FirstDay),
      /** New people with a sign-in, whose first shift has not been started. */
      waiting: z.array(Person.extend({ startDate: IsoDate, job: Job })),
    }),
  }),
  startFirstDay: endpoint({
    method: 'POST',
    path: '/people/first-days',
    summary: 'Start a new colleague’s first shift',
    access: 'people.manage_tasks',
    scope: 'branch',
    body: z.object({ id: Id, staffId: Id }),
    response: Ok,
  }),
  signFirstDay: endpoint({
    method: 'POST',
    path: '/people/first-days/:id/sign',
    summary: 'Sign off a finished first shift',
    access: 'people.manage_tasks',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
}
