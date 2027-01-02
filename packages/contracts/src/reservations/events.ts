import { z } from 'zod'
import type { EventDefs } from '../shared/event.ts'
import { Id, IsoDateTime } from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'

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
  allergies: z.array(Allergen).optional(),
  notes: z.string().nullable().optional(),
  occasion: z.enum(['birthday', 'anniversary', 'business', 'other']).nullable().optional(),
})

/** Events this module announces. Names start with "reservations.". The inbox sends the messages. */
export const reservationsEvents = {
  'reservations.booked': Reservation,
  'reservations.changed': Reservation.extend({ message: z.string().optional() }),
  'reservations.cancelled': Reservation.extend({ reason: z.string().nullable() }),
  'reservations.reminder_due': Reservation,
  'reservations.arrived': Reservation.extend({
    orderId: Id.nullable(),
    /** How long the table is theirs. Ordering says on the table when it is needed again. */
    durationMinutes: z.int().optional(),
    /** Set when whoever seated the party was practising, so that the order is practice too. */
    trainingId: Id.nullable().optional(),
  }),
  /** The allergies or the note of a booking were written or changed. The guest is not told. */
  'reservations.noted': Reservation,
  'reservations.no_show': Reservation,
  /** The host marked a seated party as gone. */
  'reservations.left': Reservation,
  /** A waiting party's table is ready. */
  'reservations.table_ready': Reservation,
  /** Seated by mistake and put back: an order opened for it with nothing on it is closed. */
  'reservations.unseated': z.object({ reservationId: Id }),
  /** A time somebody asked for is bookable again. */
  'reservations.table_free': z.object({
    wantedId: Id,
    name: z.string(),
    phone: z.string(),
    language: z.enum(['en', 'ar']),
    at: IsoDateTime,
    partySize: z.int(),
    link: z.string(),
  }),
} satisfies EventDefs
