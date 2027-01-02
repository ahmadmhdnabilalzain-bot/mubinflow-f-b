import type { ReservationStatus, StatusAction } from '@mubinflow/contracts'

/** What can be done with a reservation in each state, and where it leads. */
const MOVES: Record<StatusAction, Partial<Record<ReservationStatus, ReservationStatus>>> = {
  arrive: { booked: 'arrived' },
  seat: { booked: 'seated', arrived: 'seated', waiting: 'seated', ready: 'seated' },
  late: { booked: 'booked' },
  no_show: { booked: 'no_show', ready: 'no_show' },
  cancel: { booked: 'cancelled', arrived: 'cancelled', waiting: 'cancelled', ready: 'cancelled' },
  finish: { seated: 'left', arrived: 'left' },
  ready: { waiting: 'ready' },
  restore: { cancelled: 'booked', no_show: 'booked' },
  unseat: { seated: 'booked', arrived: 'booked' },
}

export const nextStatus = (from: ReservationStatus, action: StatusAction): ReservationStatus | null =>
  MOVES[action][from] ?? null

/** States that hold a table. */
export const HOLDING: ReservationStatus[] = ['ready', 'booked', 'arrived', 'seated']
