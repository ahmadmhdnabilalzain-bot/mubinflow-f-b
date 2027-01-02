import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IsoDate, IsoDateTime } from '../shared/fields.ts'

/** Iftar at Maghrib: food paid ahead that is to be on the table as the fast is broken. */

export const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const IftarSettings = z.object({
  /** Offered to guests who order ahead, and counted down for the kitchen. */
  enabled: z.boolean(),
  /** Where the branch is. Null: the place told to the online shop, else the middle of the emirate. */
  place: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable(),
  /** How long carrying takes: the kitchen is to have the food ready this long before Maghrib. */
  runMinutes: z.int().min(0).max(30),
  /** The official times typed in, by date. They win over the worked-out ones. */
  official: z.record(IsoDate, ClockTime),
})
export type IftarSettings = z.infer<typeof IftarSettings>

export const IftarSetup = z.object({
  settings: IftarSettings,
  /** What the place was taken from. */
  placeFrom: z.enum(['typed', 'shop', 'emirate']),
  days: z.array(z.object({ date: IsoDate, calculated: ClockTime, official: ClockTime.nullable() })),
})
export type IftarSetup = z.infer<typeof IftarSetup>

export const IftarOrder = z.object({
  orderId: Id,
  number: z.int(),
  /** Table names, else the guest's name. */
  where: z.string(),
  /** held: not yet due in the kitchen. */
  state: z.enum(['held', 'waiting', 'cooking', 'ready', 'served']),
  dishes: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int() })),
  /** When the kitchen gets it, while it is held. */
  startsAt: IsoDateTime.nullable(),
  /** Ready tickets a runner marks as carried out. */
  readyTicketIds: z.array(Id),
})
export type IftarOrder = z.infer<typeof IftarOrder>

export const IftarBoard = z.object({
  enabled: z.boolean(),
  date: IsoDate,
  maghribAt: IsoDateTime.nullable(),
  /** official: typed in by the venue. */
  source: z.enum(['official', 'calculated']),
  /** Ready by then, so that runners can carry it. */
  readyBy: IsoDateTime.nullable(),
  orders: z.array(IftarOrder),
})
export type IftarBoard = z.infer<typeof IftarBoard>

export const iftarApi = {
  iftarKitchen: endpoint({
    method: 'GET',
    path: '/ordering/iftar/kitchen',
    summary: 'Today’s countdown to Maghrib for the kitchen',
    access: 'ordering.run_kitchen',
    scope: 'branch',
    response: IftarBoard,
  }),
  iftarRunners: endpoint({
    method: 'GET',
    path: '/ordering/iftar/runners',
    summary: 'Today’s countdown to Maghrib for those who carry the food',
    access: 'ordering.take_orders',
    scope: 'branch',
    response: IftarBoard,
  }),
  iftarSetup: endpoint({
    method: 'GET',
    path: '/ordering/iftar/settings',
    summary: 'Iftar settings and the Maghrib times of the coming weeks',
    access: 'ordering.setup',
    scope: 'branch',
    response: IftarSetup,
  }),
  saveIftar: endpoint({
    method: 'PUT',
    path: '/ordering/iftar/settings',
    summary: 'Switch iftar at Maghrib on, and type official times',
    access: 'ordering.setup',
    scope: 'branch',
    body: IftarSettings,
    response: IftarSetup,
  }),
}
