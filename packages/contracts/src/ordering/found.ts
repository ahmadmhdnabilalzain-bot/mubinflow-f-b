import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDateTime, Language, Ok } from '../shared/fields.ts'

export const FoundStatus = z.enum(['kept', 'returned', 'disposed'])
export type FoundStatus = z.infer<typeof FoundStatus>

/** Something a guest left behind. */
export const FoundItem = z.object({
  id: Id,
  what: z.string(),
  foundAt: IsoDateTime,
  foundBy: z.string(),
  tableId: Id.nullable(),
  tableName: z.string().nullable(),
  /** Where, when it was not at a table. */
  place: z.string().nullable(),
  photoFileId: Id.nullable(),
  status: FoundStatus,
  askedAt: IsoDateTime.nullable(),
  askedBy: z.string().nullable(),
  /** To whom it went, or what was done with it. */
  note: z.string().nullable(),
  closedAt: IsoDateTime.nullable(),
})
export type FoundItem = z.infer<typeof FoundItem>

export const FoundInput = z
  .object({
    /** Made up by the screen, so that tapping twice keeps one record. */
    id: Id,
    what: z.string().trim().min(2).max(120),
    tableId: Id.nullable(),
    place: z.string().trim().max(120).nullable(),
    photoFileId: Id.nullable(),
  })
  .refine((f) => f.tableId !== null || Boolean(f.place), { message: 'where_needed', path: ['place'] })
export type FoundInput = z.infer<typeof FoundInput>

/** A party that sat where the thing was found, on that day. */
export const FoundGuest = z.object({
  orderId: Id,
  orderNumber: z.int(),
  from: IsoDateTime,
  /** Null: still there. */
  to: IsoDateTime.nullable(),
  waiterName: z.string().nullable(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  language: Language,
})
export type FoundGuest = z.infer<typeof FoundGuest>

const staff = { access: 'ordering.take_orders', scope: 'branch' } as const

export const foundApi = {
  list: endpoint({
    method: 'GET',
    path: '/ordering/found',
    summary: 'What was found and is still kept, or what has gone',
    ...staff,
    query: z.object({ show: z.enum(['kept', 'done']).default('kept') }),
    response: z.object({ items: z.array(FoundItem) }),
  }),
  log: endpoint({
    method: 'POST',
    path: '/ordering/found',
    summary: 'Write down something left behind',
    ...staff,
    body: FoundInput,
    response: Ok,
  }),
  who: endpoint({
    method: 'GET',
    path: '/ordering/found/:id/who',
    summary: 'Who sat at that table that day',
    access: 'guests.find',
    scope: 'branch',
    params: IdParams,
    response: z.object({ guests: z.array(FoundGuest) }),
  }),
  asked: endpoint({
    method: 'POST',
    path: '/ordering/found/:id/asked',
    summary: 'A guest was asked about it',
    access: 'guests.find',
    scope: 'branch',
    params: IdParams,
    body: z.object({ orderId: Id }),
    response: Ok,
  }),
  close: endpoint({
    method: 'POST',
    path: '/ordering/found/:id/close',
    summary: 'Given back, or got rid of',
    ...staff,
    params: IdParams,
    body: z.object({ status: FoundStatus.exclude(['kept']), note: z.string().trim().max(200).optional() }),
    response: Ok,
  }),
}
