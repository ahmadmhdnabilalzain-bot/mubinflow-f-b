import type { VenueType } from '@mubinflow/contracts'
import { costOf, grossQty, microToFils, type UnitCostMicro, unitCostFrom } from '@mubinflow/core'
import { examplePriceOf, ingredientOf, type LibraryDish } from '@mubinflow/dish-library'

/**
 * What a library dish typically costs to make and is sold for, shown while choosing. These are our own estimates,
 * not researched with any supplier or venue, and are always labelled as estimates on screen. The venue's own
 * supplier bills take the place of the example cost of each ingredient they cover.
 */

/** The share of a selling price that ingredients usually take, by the kind of venue, in basis points. */
const FOOD_SHARE_BP: Record<VenueType, number> = {
  restaurant: 3_000,
  cafe: 2_800,
  bakery: 3_000,
  bar: 2_200,
  lounge: 2_000,
  nightclub: 1_500,
  shisha: 2_000,
  cloud_kitchen: 3_200,
  food_truck: 3_300,
  catering: 3_500,
  hotel_outlet: 2_500,
  beach_club: 2_000,
  canteen: 4_500,
  store: 3_000,
}

/** Drinks, shisha and some courses carry less of their price in ingredients than a main dish does. */
const COURSE_BP: Partial<Record<LibraryDish['course'], number>> = {
  soup: 7_000,
  salad: 9_000,
  dessert: 7_000,
  bakery: 8_000,
  hot_drink: 6_000,
  cold_drink: 8_000,
  juice: 9_000,
  mocktail: 7_000,
  cocktail: 8_000,
  shisha: 5_000,
}

export interface TypicalFigures {
  costFils: number
  priceFils: number
  /** Every ingredient's cost is from the venue's own bills. */
  ownCosts: boolean
}

export function typicalFigures(
  dish: Pick<LibraryDish, 'course' | 'recipe'>,
  venue: VenueType,
  /** The venue's own cost of one base unit of a library ingredient, when it has bought it. */
  own: (key: string) => UnitCostMicro | null,
): TypicalFigures | null {
  if (dish.recipe.length === 0) return null
  let micro = 0
  let ownCosts = true
  for (const line of dish.recipe) {
    const ingredient = ingredientOf(line.ingredient)
    const bought = own(line.ingredient)
    if (bought === null) ownCosts = false
    const example = examplePriceOf(ingredient)
    const unit = bought ?? unitCostFrom(example.netFils, example.qty)
    micro += costOf(grossQty(Math.round(line.qty * 1_000), ingredient.usableBp), unit)
  }
  const costFils = microToFils(micro)
  const share = (FOOD_SHARE_BP[venue] * (COURSE_BP[dish.course] ?? 10_000)) / 10_000
  // A menu price includes VAT and the cost does not. Rounded up to a whole dirham, as menus are written.
  const priceFils = Math.max(200, Math.ceil((costFils * 10_000 * 1.05) / share / 100) * 100)
  return { costFils, priceFils, ownCosts }
}
