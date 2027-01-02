/**
 * When an online booking has to show that the number is the guest's. Made-up numbers cost nothing, so a code is asked
 * where the venue wants one, where one night fills unusually fast, and where one address books again and again.
 */
export const PROOF_LIMITS = {
  /** Bookings a day from one address without a code. A venue's Wi-Fi and a phone network share addresses. */
  unprovenPerAddress: 3,
  /** Where no code can be sent: the most one address books in a day at all. */
  perAddressWithoutCodes: 8,
} as const

export interface ProofQuestion {
  rule: 'never' | 'busy' | 'always'
  busyPerHour: number
  /** Online bookings for this night made in the last hour. */
  thisNightLastHour: number
  /** Bookings without a code from this address in the last day. */
  unprovenFromAddress: number
}

export function needsCode(q: ProofQuestion): boolean {
  if (q.unprovenFromAddress >= PROOF_LIMITS.unprovenPerAddress) return true
  if (q.rule === 'always') return true
  return q.rule === 'busy' && q.thisNightLastHour >= q.busyPerHour
}
