import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDateTime, Ok } from '../shared/fields.ts'

/* Cars left with the valet. The guest asks for theirs from their own phone. */

export const ValetStatus = z.enum(['parked', 'asked', 'ready', 'returned', 'overnight'])
export type ValetStatus = z.infer<typeof ValetStatus>

export const ValetTicket = z.object({
  id: Id,
  number: z.int(),
  plate: z.string(),
  car: z.string().nullable(),
  status: ValetStatus,
  orderId: Id.nullable(),
  tableNames: z.array(z.string()),
  parkedAt: IsoDateTime,
  askedAt: IsoDateTime.nullable(),
  /** The guest's page for this car. */
  url: z.string(),
})
export type ValetTicket = z.infer<typeof ValetTicket>

export const ValetInput = z.object({
  plate: z.string().trim().toUpperCase().min(1).max(30),
  /** Make and colour, to find it by. */
  car: z.string().trim().max(60).nullish(),
  /** The bill of the guest who left it. */
  orderId: Id.nullish(),
})
export type ValetInput = z.input<typeof ValetInput>

export const CarStatus = z.object({
  venueName: z.string(),
  venueNameAr: z.string().nullable(),
  number: z.int(),
  plate: z.string(),
  status: ValetStatus,
  /** The venue's number for a ride home, where it gave one. */
  taxiPhone: z.string().nullable(),
})
export type CarStatus = z.infer<typeof CarStatus>

const door = { access: 'nightlife.door', scope: 'branch' } as const
const IdOnly = z.object({ id: Id })
const Car = z.object({ branchId: Id, token: z.string().min(40).max(80) })

export const valetApi = {
  list: endpoint({
    method: 'GET',
    path: '/nightlife/valet',
    summary: 'Cars with the valet, those asked for first',
    ...door,
    response: z.array(ValetTicket),
  }),
  park: endpoint({
    method: 'POST',
    path: '/nightlife/valet',
    summary: 'Take a car in and give it a number',
    ...door,
    body: ValetInput,
    response: ValetTicket,
  }),
  mark: endpoint({
    method: 'POST',
    path: '/nightlife/valet/:id',
    summary: 'Say a car is asked for, at the door, or given back',
    ...door,
    params: IdOnly,
    body: z.object({ status: z.enum(['asked', 'ready', 'returned']) }),
    response: Ok,
  }),
  tie: endpoint({
    method: 'PUT',
    path: '/nightlife/valet/:id/bill',
    summary: 'Say which bill a car belongs to',
    ...door,
    params: IdOnly,
    body: z.object({ orderId: Id.nullable() }),
    response: Ok,
  }),
  // Under /payments: read at the till, by whoever takes money.
  forOrder: endpoint({
    method: 'GET',
    path: '/payments/orders/:id/car',
    summary: 'The car that belongs to a bill',
    access: 'payments.take',
    scope: 'branch',
    params: IdOnly,
    response: z.object({
      car: ValetTicket.nullable(),
      /** The venue's number for a ride home, given only where this bill has drinks. */
      taxiPhone: z.string().nullable(),
    }),
  }),
  stayForOrder: endpoint({
    method: 'POST',
    path: '/payments/orders/:id/car/stays',
    summary: 'The guest leaves their car here tonight',
    access: 'payments.take',
    scope: 'branch',
    params: IdOnly,
    response: Ok,
  }),
  askForOrder: endpoint({
    method: 'POST',
    path: '/payments/orders/:id/car',
    summary: 'Ask the valet for the car of a bill',
    access: 'payments.take',
    scope: 'branch',
    params: IdOnly,
    response: Ok,
  }),
}

export const valetPublicApi = {
  status: endpoint({
    method: 'GET',
    path: '/public/nightlife/:branchId/car/:token',
    summary: 'Where my car is',
    access: 'public',
    limit: { max: 240, minutes: 10 },
    secret: true,
    params: Car,
    response: CarStatus,
  }),
  ask: endpoint({
    method: 'POST',
    path: '/public/nightlife/:branchId/car/:token',
    summary: 'Bring my car',
    access: 'public',
    limit: { max: 20, minutes: 10 },
    secret: true,
    params: Car,
    response: Ok,
  }),
  stay: endpoint({
    method: 'POST',
    path: '/public/nightlife/:branchId/car/:token/stay',
    summary: 'I leave my car here tonight',
    access: 'public',
    limit: { max: 20, minutes: 10 },
    secret: true,
    params: Car,
    response: Ok,
  }),
}
