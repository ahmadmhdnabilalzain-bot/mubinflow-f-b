/** What to take out of the freezer and what to make ahead for one day. Pure. */

export interface PrepIngredient {
  ingredientId: string
  kind: 'bought' | 'prepared'
  /** A prepared item whose batches are recorded, so that the books know how much there is. */
  stocked: boolean
  storage: 'ambient' | 'chilled' | 'frozen'
  /** What the day is expected to use, milli base units. */
  needQty: number
  /** Usable stock on the books. */
  haveQty: number
}

export interface PrepLine {
  ingredientId: string
  /** thaw: from the freezer to the fridge. make: a prepared item to cook or mix ahead. */
  task: 'thaw' | 'make'
  qty: number
  needQty: number
  haveQty: number
  /** The freezer holds less than the day needs. */
  short: boolean
}

/** Up to the next 100 g, 100 ml or whole piece: nobody weighs out 437 g. */
export const roundUp = (qty: number, unit: 'g' | 'ml' | 'pc') => {
  const step = unit === 'pc' ? 1_000 : 100_000
  return Math.ceil(qty / step) * step
}

export function planPrep<T extends PrepIngredient & { baseUnit: 'g' | 'ml' | 'pc' }>(
  items: readonly T[],
): (PrepLine & { of: T })[] {
  return items.flatMap((item): (PrepLine & { of: T })[] => {
    const have = Math.max(0, item.haveQty)
    const base = { of: item, ingredientId: item.ingredientId, needQty: item.needQty, haveQty: have }
    // A prepared item kept frozen is taken out like anything else once there is some.
    if (item.storage === 'frozen' && (item.kind === 'bought' || have >= item.needQty)) {
      if (item.needQty <= 0 || have <= 0) {
        return item.needQty > 0 ? [{ ...base, task: 'thaw', qty: 0, short: true }] : []
      }
      const wanted = roundUp(item.needQty, item.baseUnit)
      return [{ ...base, task: 'thaw', qty: Math.min(wanted, have), short: have < item.needQty }]
    }
    if (item.kind !== 'prepared' || !item.stocked) return []
    const missing = item.needQty - have
    if (missing <= 0) return []
    return [{ ...base, task: 'make', qty: roundUp(missing, item.baseUnit), short: false }]
  })
}
