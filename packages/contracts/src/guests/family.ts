import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, Ok } from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'

/** The family card: children, only with the parent's yes, and as little as possible about each. */

export const ChildInput = z.object({
  /** A first name or nickname is enough. */
  name: z.string().trim().min(1).max(40),
  birthYear: z.int().min(2000).max(2100),
  birthMonth: z.int().min(1).max(12),
  birthDay: z.int().min(1).max(31).nullish(),
  allergies: z.array(Allergen).max(20).default([]),
})
export type ChildInput = z.input<typeof ChildInput>

/** What whoever serves the family sees. */
export const Child = z.object({
  id: Id,
  name: z.string(),
  age: z.int(),
  /** Days until the birthday. Null when the day of birth is not known. */
  birthdayIn: z.int().nullable(),
  birthYear: z.int(),
  birthMonth: z.int(),
  birthDay: z.int().nullable(),
  /** Empty for those who may not see allergies. */
  allergies: z.array(Allergen),
})
export type Child = z.infer<typeof Child>

const ChildParams = z.object({ id: Id, childId: Id })

export const familyApi = {
  children: endpoint({
    method: 'GET',
    path: '/guests/:id/children',
    summary: 'The children on a family card',
    access: 'guests.find',
    params: IdParams,
    response: z.array(Child),
  }),
  save: endpoint({
    method: 'PUT',
    path: '/guests/:id/children/:childId',
    summary: 'Add or change a child, with the consent of the parent',
    access: 'guests.health',
    params: ChildParams,
    body: ChildInput.extend({ consent: z.boolean() }),
    response: Ok,
  }),
  remove: endpoint({
    method: 'DELETE',
    path: '/guests/:id/children/:childId',
    summary: 'Take a child off the family card',
    access: 'guests.health',
    params: ChildParams,
    response: Ok,
  }),
  withdraw: endpoint({
    method: 'POST',
    path: '/guests/:id/children/withdraw',
    summary: 'The parent takes their yes back: every child is removed',
    access: 'guests.health',
    params: IdParams,
    response: Ok,
  }),
}
