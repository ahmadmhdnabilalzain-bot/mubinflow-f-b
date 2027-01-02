import type { HotelProvider, HotelStay } from '@mubinflow/contracts'

export interface PostingRequest {
  /** The same id again must not charge the room twice. */
  id: string
  room: string
  guestName: string
  /** Negative for money given back. */
  amountFils: number
  checkNumber: string
}

/** The hotel's own system (a property management system): who is in a room, and charges to it. */
export interface HotelSystem {
  findStay(room: string): Promise<HotelStay | null>
  post(posting: PostingRequest): Promise<{ reference: string }>
}

export class HotelRefused extends Error {}

const NAMES = ['A. Haddad', 'M. Schmidt', 'S. Rao', 'L. Chen', 'J. Okafor', 'R. Costa']

/**
 * A stand-in for trying the screens and tests: rooms 101 to 130 are occupied, every third without a package, and
 * room 130 refuses charges, as a checked-out room would.
 */
export const testHotelSystem: HotelSystem = {
  async findStay(room) {
    const n = Number(room)
    if (!Number.isInteger(n) || n < 101 || n > 130) return null
    return {
      room,
      guestName: NAMES[n % NAMES.length] as string,
      persons: n % 2 === 0 ? 2 : 1,
      packageCode: n % 3 === 0 ? null : 'BB',
      checkOut: null,
    }
  },
  async post(posting) {
    if (posting.room === '130') throw new HotelRefused('The room has checked out')
    return { reference: `TEST-${posting.id.slice(-8)}` }
  },
}

/** What the adapter for Oracle OPERA Cloud (OHIP), and others like it, still needs before it can be written and run. */
export const NEEDED_BY_PROVIDER: Record<HotelProvider, string[]> = {
  none: [],
  test: [],
  opera: ['gateway_url', 'client_credentials', 'application_key', 'hotel_id', 'transaction_codes', 'adapter'],
}

const connected: Partial<Record<HotelProvider, HotelSystem>> = {}

/** Where a real adapter plugs in. */
export const setHotelSystem = (provider: HotelProvider, system: HotelSystem) => {
  connected[provider] = system
}

export const hotelSystem = (provider: HotelProvider, testAllowed: boolean): HotelSystem | null =>
  provider === 'test' ? (testAllowed ? testHotelSystem : null) : (connected[provider] ?? null)
