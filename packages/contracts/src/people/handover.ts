/** The shift handover: what broke, what ran out, who is unhappy, read and signed by the next shift. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDate, IsoDateTime, Ok } from '../shared/fields.ts'

const Part = z.string().trim().max(500).nullish()

export const ShiftHandoverInput = z.object({
  id: Id,
  broke: Part,
  ranOut: Part,
  unhappy: Part,
  other: Part,
})
export type ShiftHandoverInput = z.infer<typeof ShiftHandoverInput>

export const ShiftHandover = z.object({
  id: Id,
  day: IsoDate,
  at: IsoDateTime,
  fromName: z.string(),
  mine: z.boolean(),
  broke: z.string().nullable(),
  ranOut: z.string().nullable(),
  unhappy: z.string().nullable(),
  other: z.string().nullable(),
  signatures: z.array(z.object({ name: z.string(), at: IsoDateTime })),
  signedByMe: z.boolean(),
})
export type ShiftHandover = z.infer<typeof ShiftHandover>

export const handoverApi = {
  handovers: endpoint({
    method: 'GET',
    path: '/people/me/handovers',
    summary: 'The latest shift handovers of the branch, and any nobody has signed',
    access: 'people.self',
    scope: 'branch',
    response: z.array(ShiftHandover),
  }),
  writeHandover: endpoint({
    method: 'POST',
    path: '/people/me/handovers',
    summary: 'Hand the shift over',
    access: 'people.self',
    scope: 'branch',
    body: ShiftHandoverInput,
    response: Ok,
  }),
  signHandover: endpoint({
    method: 'POST',
    path: '/people/me/handovers/:id/sign',
    summary: 'Sign that I have read a handover',
    access: 'people.self',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  handoverBook: endpoint({
    method: 'GET',
    path: '/people/handovers',
    summary: 'The handovers of the last thirty days with who signed them',
    access: 'people.manage_tasks',
    scope: 'branch',
    response: z.array(ShiftHandover),
  }),
}
