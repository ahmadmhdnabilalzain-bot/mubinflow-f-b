/**
 * Couriers of other companies. Each is one adapter behind this interface, so that booking, following and paying for
 * a rider works the same whoever sends them. Only the practice courier exists: a real one needs an account with
 * that company, and its official documentation.
 */
import type { CourierJobState, CourierProvider } from '@mubinflow/contracts'
import type { Config } from '../../../platform/config.ts'

export interface CourierTrip {
  pickup: string
  dropOff: string
  customerName: string | null
  phone: string | null
}

export interface CourierStatus {
  state: CourierJobState
  rider: { name: string; phone: string | null; lat: number | null; lng: number | null } | null
  proof: { receivedBy: string; at: string } | null
}

export interface Courier {
  quote(trip: CourierTrip): Promise<{ feeFils: number; etaMinutes: number }>
  /** The same key asked twice books one rider. */
  order(trip: CourierTrip, key: string, now: Date): Promise<{ reference: string; trackingUrl: string | null }>
  cancel(reference: string): Promise<void>
  status(reference: string, now: Date): Promise<CourierStatus>
}

const PRACTICE_FEE = 1_500

/** Moves by the clock alone, so that it behaves the same on every server and keeps nothing in memory. */
export const practiceCourier: Courier = {
  quote: async () => ({ feeFils: PRACTICE_FEE, etaMinutes: 20 }),
  order: async (_trip, key, now) => ({
    reference: `PRACTICE-${now.getTime()}-${key.slice(-6)}`,
    trackingUrl: null,
  }),
  cancel: async () => {},
  status: async (reference, now) => {
    const bookedAt = Number(reference.split('-')[1])
    const minutes = (now.getTime() - bookedAt) / 60_000
    const rider = { name: 'Practice rider', phone: null, lat: 25.2048, lng: 55.2708 }
    if (minutes < 2) return { state: 'booked', rider: null, proof: null }
    if (minutes < 8) return { state: 'rider_assigned', rider, proof: null }
    if (minutes < 20) return { state: 'picked_up', rider, proof: null }
    return {
      state: 'delivered',
      rider,
      proof: { receivedBy: 'Practice signature', at: new Date(bookedAt + 20 * 60_000).toISOString() },
    }
  },
}

/** Null when this provider cannot be used on this system: the practice courier never on a live one. */
export const courierOf = (config: Pick<Config, 'env'>, provider: CourierProvider): Courier | null =>
  provider === 'practice' && config.env !== 'production' ? practiceCourier : null
