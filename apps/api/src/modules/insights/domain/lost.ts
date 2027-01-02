import { addDays, businessDay, UAE_OFFSET_MINUTES } from '@mubinflow/core'

/**
 * What a dish would have sold while it was off sale: what it usually sells in those hours on that day of the week,
 * over the four weeks before. Days on which it was also off sale say nothing and are left out.
 */

const HOUR = 3_600_000
const WEEKS = 4

export interface Piece {
  day: string
  /** Hour of the day in the UAE. */
  hour: number
  /** How much of that hour the dish was off. */
  share: number
}

/** A stretch of time cut at the hours, each piece with its business day. */
export function pieces(fromMs: number, toMs: number, closingHour: number): Piece[] {
  const out: Piece[] = []
  for (let at = fromMs; at < toMs; ) {
    const next = Math.min(toMs, (Math.floor(at / HOUR) + 1) * HOUR)
    out.push({
      day: businessDay(new Date(at), closingHour),
      hour: new Date(at + UAE_OFFSET_MINUTES * 60_000).getUTCHours(),
      share: (next - at) / HOUR,
    })
    at = next
  }
  return out
}

export interface Usual {
  /** Days the branch sold anything. */
  traded: ReadonlySet<string>
  /** "day hour" of one dish: milli portions and what they brought before VAT. */
  sold: ReadonlyMap<string, { qty: number; netFils: number }>
}

export interface Lost {
  /** Milli portions. */
  qty: number
  netFils: number
}

/** Null when no earlier week can be compared. */
export function lostIn(missing: readonly Piece[], usual: Usual, offDays: ReadonlySet<string>): Lost | null {
  let qty = 0
  let netFils = 0
  let known = false
  // The price a portion really brought, over everything known of the dish.
  let soldQty = 0
  let soldFils = 0
  for (const s of usual.sold.values()) {
    soldQty += s.qty
    soldFils += s.netFils
  }
  for (const piece of missing) {
    const days = Array.from({ length: WEEKS }, (_, i) => addDays(piece.day, -7 * (i + 1))).filter(
      (d) => usual.traded.has(d) && !offDays.has(d),
    )
    if (days.length === 0) continue
    known = true
    const sum = days.reduce((n, d) => n + (usual.sold.get(`${d} ${piece.hour}`)?.qty ?? 0), 0)
    qty += (sum / days.length) * piece.share
  }
  if (!known) return null
  if (soldQty > 0) netFils = (qty * soldFils) / soldQty
  return { qty: Math.round(qty), netFils: Math.round(netFils) }
}
