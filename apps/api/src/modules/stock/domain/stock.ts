import { type QtyMilli, roundDiv } from '@mubinflow/core'

export interface BatchBalance {
  batchId: string | null
  placeId: string
  qty: QtyMilli
  expiresOn: string | null
  /** Tie-breaker: older batches first. */
  receivedOn: string | null
}

export interface Take {
  batchId: string | null
  placeId: string
  qty: QtyMilli
}

/**
 * Which batches a quantity comes out of: the place it is used from first, and within a place the one that
 * expires first. What no batch covers comes out of the usual place, which may then go below zero. What goes back to a
 * supplier comes out of the batches that had to go (`first`).
 */
export function takeFefo(
  balances: readonly BatchBalance[],
  qty: QtyMilli,
  usualPlace: string,
  first: ReadonlySet<string> = new Set(),
): Take[] {
  const mustGo = (b: BatchBalance) => Number(b.batchId !== null && first.has(b.batchId))
  const far = '9999-12-31'
  const order = balances
    .filter((b) => b.qty > 0)
    .sort(
      (a, b) =>
        mustGo(b) - mustGo(a) ||
        Number(b.placeId === usualPlace) - Number(a.placeId === usualPlace) ||
        (a.expiresOn ?? far).localeCompare(b.expiresOn ?? far) ||
        (a.receivedOn ?? far).localeCompare(b.receivedOn ?? far),
    )
  const takes: Take[] = []
  let left = qty
  for (const b of order) {
    if (left <= 0) break
    const part = Math.min(left, b.qty)
    takes.push({ batchId: b.batchId, placeId: b.placeId, qty: part })
    left -= part
  }
  if (left > 0) {
    const loose = takes.find((t) => t.batchId === null && t.placeId === usualPlace)
    if (loose) loose.qty += left
    else takes.push({ batchId: null, placeId: usualPlace, qty: left })
  }
  return takes
}

/** What just happened to the level, so each alert is sent once, at the moment of crossing. */
export function crossings(before: QtyMilli, after: QtyMilli, reorderQty: QtyMilli | null) {
  return {
    low: reorderQty !== null && before >= reorderQty && after < reorderQty,
    depleted: before > 0 && after <= 0,
    replenished: before <= 0 && after > 0,
  }
}

/** A level that covers the delivery time plus one day of normal use. */
export function suggestedLevel(usedQty: QtyMilli, days: number, leadDays: number): QtyMilli {
  if (days <= 0 || usedQty <= 0) return 0
  return Number(roundDiv(BigInt(usedQty) * BigInt(leadDays + 1), BigInt(days)))
}

/**
 * The share of a sold line that is undone by this void, such that voiding a line in pieces gives back exactly
 * what it took, never a thousandth more or less.
 */
export function returnShare(
  taken: number,
  lineQty: QtyMilli,
  voidedBefore: QtyMilli,
  voidedNow: QtyMilli,
): number {
  const upTo = (qty: QtyMilli) =>
    Number(roundDiv(BigInt(taken) * BigInt(Math.min(qty, lineQty)), BigInt(lineQty)))
  return upTo(voidedBefore + voidedNow) - upTo(voidedBefore)
}

export interface DishSales {
  id: string
  sold: number
  marginFils: number
}

/**
 * The four groups of menu engineering. Popular means at least 70% of an equal share of all portions sold;
 * profitable means at least the average margin of a portion.
 */
export function menuGroups(
  dishes: readonly DishSales[],
): Map<string, 'star' | 'popular' | 'profitable' | 'weak'> {
  const total = dishes.reduce((s, d) => s + d.sold, 0)
  const margin = total > 0 ? dishes.reduce((s, d) => s + d.sold * d.marginFils, 0) / total : 0
  const popular = dishes.length > 0 ? (total / dishes.length) * 0.7 : 0
  return new Map(
    dishes.map((d) => [
      d.id,
      d.sold >= popular
        ? d.marginFils >= margin
          ? 'star'
          : 'popular'
        : d.marginFils >= margin
          ? 'profitable'
          : 'weak',
    ]),
  )
}

/** Menu price with VAT at which the cost is the target share of what is left after VAT. Rounded up to 25 fils. */
export function priceForTarget(costFils: number, targetCostBp: number, vatBp = 500): number {
  if (costFils <= 0 || targetCostBp <= 0) return 0
  const gross = roundDiv(BigInt(costFils) * BigInt(10_000 + vatBp), BigInt(targetCostBp))
  return Number(((gross + 24n) / 25n) * 25n)
}

export const withoutVat = (priceFils: number, vatBp = 500) =>
  Number(roundDiv(BigInt(priceFils) * 10_000n, BigInt(10_000 + vatBp)))
