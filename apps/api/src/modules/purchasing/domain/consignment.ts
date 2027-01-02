/** How much of what suppliers left with us has been used. Pure. */
export interface Left {
  supplierId: string
  /** Delivered on consignment and neither billed nor given back. */
  outstandingQty: number
  /** When this supplier first left any: used goods are counted against the longest here first. */
  since: string
}

/**
 * Our own goods go first: theirs count as used only by as much as the shelf holds less than what is outstanding.
 * Whatever was used is put down to the supplier who delivered first.
 */
export function splitUsed<T extends Left>(onHandQty: number, left: readonly T[]) {
  let used = Math.max(0, left.reduce((s, l) => s + l.outstandingQty, 0) - Math.max(0, onHandQty))
  return [...left]
    .sort((a, b) => a.since.localeCompare(b.since) || a.supplierId.localeCompare(b.supplierId))
    .map((l) => {
      const usedQty = Math.min(used, l.outstandingQty)
      used -= usedQty
      return { ...l, usedQty, heldQty: l.outstandingQty - usedQty }
    })
}

/** What is still owed of a rebate: earned on the purchases, less what already came. */
export function rebateEarned(purchasesFils: number, rateBp: number, minPurchasesFils: number): number {
  return purchasesFils >= minPurchasesFils && purchasesFils > 0
    ? Math.round((purchasesFils * rateBp) / 10_000)
    : 0
}
