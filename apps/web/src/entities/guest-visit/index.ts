/**
 * What this browser remembers of a guest who has not signed in: their name and mobile, and the bookings they made here.
 * A number nobody proved shows nothing made anywhere else.
 */
import { useState } from 'react'

export interface GuestDetails {
  name: string
  phone: string
}
export interface RememberedBooking {
  branchId: string
  manageToken: string
}

const DETAILS = 'mf.guest.details'
const BOOKINGS = 'mf.guest.bookings'
const KEPT = 20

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

/** Call after a booking made in this browser. */
export function rememberBooking(branchId: string, manageToken: string, details: GuestDetails): void {
  write(DETAILS, { name: details.name, phone: details.phone })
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
