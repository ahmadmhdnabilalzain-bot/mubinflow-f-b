/**
 * What this browser remembers of a guest who has not signed in: their name and mobile, and the bookings they made here.
 * A number nobody proved shows nothing made anywhere else.
 */
import type { GuestNeed } from '@mubinflow/contracts'
import { useState } from 'react'

export interface GuestDetails {
  name: string
  phone: string
  /** Told once: filled in the next time this browser books. */
  needs?: GuestNeed[]
}
export interface RememberedBooking {
  branchId: string
  manageToken: string
}

const DETAILS = 'mf.guest.details'
const BOOKINGS = 'mf.guest.bookings'
const KEPT = 20
const ARRIVAL = 'mf.guest.arrival'

/** Some in-app browsers refuse storage. The page then simply remembers nothing. */
function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Nothing to do: the guest types it again next time.
  }
}

/** For filling in forms. Never put these in an address. */
export function useGuestDetails(): GuestDetails | null {
  const [details] = useState(() => read<GuestDetails>(DETAILS))
  return details
}

export const rememberedBookings = (): RememberedBooking[] => read<RememberedBooking[]>(BOOKINGS) ?? []

interface Arrival {
  slug: string
  branchId: string
  source: string
}

/** Notes which public page and link the guest came by, until the tab is closed. */
export function arrivedBy(arrival: Arrival): void {
  try {
    sessionStorage.setItem(ARRIVAL, JSON.stringify(arrival))
  } catch {
    // Not counted, and nothing else changes.
  }
}

/** Counts a booking for the link that brought the guest here. Counting never stands in their way. */
function countBooked(branchId: string): void {
  try {
    const arrival = JSON.parse(sessionStorage.getItem(ARRIVAL) ?? 'null') as Arrival | null
    if (arrival?.branchId !== branchId) return
    void fetch(`/api/public-page/${encodeURIComponent(arrival.slug)}/visit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: arrival.source, step: 'booked' }),
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // Storage refused: not counted.
  }
}

/** Call after a booking made in this browser. */
export function rememberBooking(branchId: string, manageToken: string, details: GuestDetails): void {
  countBooked(branchId)
  write(DETAILS, { name: details.name, phone: details.phone, needs: details.needs ?? [] })
  const others = rememberedBookings().filter((b) => b.manageToken !== manageToken)
  write(BOOKINGS, [{ branchId, manageToken }, ...others].slice(0, KEPT))
}

const sessionKey = (slug: string) => `mf.guest.session:${slug}`
/** The sign-in with one venue company, kept on this phone until the guest signs out. */
export const accountSession = (slug: string): string | null => read<string>(sessionKey(slug))
export const keepAccountSession = (slug: string, session: string | null): void =>
  write(sessionKey(slug), session)

/** Every sign-in this browser keeps: one per venue company it was used with. */
export function accountSessions(): string[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(sessionKey('')))
      .flatMap((key) => read<string>(key) ?? [])
  } catch {
    return []
  }
}
