/** What is worth changing about a dish, and what it would be worth a month. Nothing here changes anything. */

export interface DishFacts {
  /** What guests pay now, VAT and all. */
  priceFils: number
  /** The same without VAT. */
  netPriceFils: number
  costFils: number
  /** The price at which ingredients would take the share the venue aims for. */
  targetPriceFils: number
  /** Milli portions sold in four weeks. */
  qty: number
}

export interface Suggestion {
  kind: 'raise_price' | 'take_off'
  /** Null for a dish to take off the menu. */
  newPriceFils: number | null
  worthFils: number
}

/** A guest notices a bigger jump. The rest can follow later. */
const LARGEST_RISE_BP = 1_500
const PRICE_STEP_FILS = 50
/** Fewer portions than this in four weeks is too little to decide anything on. */
export const NEEDED_PORTIONS = 10
/** A dish this close to its target is left alone, as is anything worth under five dirhams a month. */
const LEEWAY_BP = 1_000
const WORTH_FILS = 500

export function suggestionFor(dish: DishFacts): Suggestion | null {
  const portions = dish.qty / 1_000
  if (portions < NEEDED_PORTIONS || dish.netPriceFils <= 0 || dish.priceFils <= 0) return null
  if (dish.targetPriceFils <= (dish.priceFils * (10_000 + LEEWAY_BP)) / 10_000) return null
  const largest = (dish.priceFils * (10_000 + LARGEST_RISE_BP)) / 10_000
  const newPriceFils =
    Math.floor(
      Math.min(Math.ceil(dish.targetPriceFils / PRICE_STEP_FILS) * PRICE_STEP_FILS, largest) /
        PRICE_STEP_FILS,
    ) * PRICE_STEP_FILS
  const netAfter = (dish.netPriceFils * newPriceFils) / dish.priceFils
  // Even the dearer dish would lose money on every plate.
  if (netAfter < dish.costFils) {
    const worthFils = Math.round((dish.costFils - dish.netPriceFils) * portions)
    return worthFils >= WORTH_FILS ? { kind: 'take_off', newPriceFils: null, worthFils } : null
  }
  const worthFils = Math.round((netAfter - dish.netPriceFils) * portions)
  return newPriceFils > dish.priceFils && worthFils >= WORTH_FILS
    ? { kind: 'raise_price', newPriceFils, worthFils }
    : null
}
