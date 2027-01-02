import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id, IsoDateTime } from '../shared/fields.ts'

const Reservation = z.object({
  reservationId: Id,
  guestId: Id.nullable(),
  name: z.string(),
  phone: z.string().nullable(),
  language: z.enum(['en', 'ar']),
  at: IsoDateTime,
  partySize: z.int(),
  tableIds: z.array(Id),
  source: z.enum(['staff', 'phone', 'whatsapp', 'web', 'walk_in', 'partner']),
})

/** Events this module announces. Names start with "reservations.". The inbox sends the messages. */
export const reservationsEvents = {
  'reservations.booked': Reservation,
  'reservations.changed': Reservation,
  'reservations.cancelled': Reservation.extend({ reason: z.string().nullable() }),
  'reservations.reminder_due': Reservation,
  'reservations.arrived': Reservation.extend({
    orderId: Id.nullable(),
    /** How long the table is theirs. Ordering says on the table when it is needed again. */
    durationMinutes: z.int().optional(),
  }),
  'reservations.no_show': Reservation,
  /** The host marked a seated party as gone. */
  'reservations.left': Reservation,
  /** A waiting party's table is ready. */
  'reservations.table_ready': Reservation,
} satisfies EventDefs
