/**
 * What an ingredient roughly costs a UAE venue to buy, before VAT, in fils for a kilogram, a litre or a piece. These
 * are estimates written for this library, not a price list and not researched with any supplier: they show a new
 * venue what its dish costs look like, marked as an example, until its own supplier bills replace them.
 */
import type { LibraryIngredient } from './types.ts'

const BY_CATEGORY: Record<LibraryIngredient['category'], number> = {
  meat: 4_000,
  poultry: 1_800,
  seafood: 4_500,
  dairy: 1_500,
  vegetables: 700,
  fruit: 1_200,
  dry: 1_200,
  bakery: 1_500,
  drinks: 900,
  alcohol: 9_000,
  shisha: 12_000,
  other: 2_000,
}

const OWN: Record<string, number> = {
  lamb: 5_500,
  beef_steak: 7_500,
  camel: 5_000,
  hammour: 6_500,
  prawns: 4_000,
  salmon: 7_000,
  milk: 550,
  laban: 500,
  camel_milk: 2_500,
  oil: 800,
  olive_oil: 3_500,
  rice: 800,
  flour: 300,
  sugar: 300,
  salt: 100,
  coffee_beans: 7_000,
  black_tea: 3_000,
  saffron: 1_500_000,
  cardamom: 9_000,
  ice: 100,
  water_bottle: 150,
  cola: 400,
  onion: 300,
  potato: 350,
  tomato: 500,
  lemon: 900,
}

/** Pieces are priced one by one. */
const PIECE: Record<string, number> = {
  egg: 60,
  arabic_bread: 50,
  burger_bun: 120,
  hot_dog_bun: 100,
  tortilla: 80,
  taco_shell: 90,
  coal: 40,
}

/** The price of a thousand grams or millilitres, or of one piece, as quantities are counted: in thousandths. */
export function examplePriceOf(ingredient: LibraryIngredient): { netFils: number; qty: number } {
  if (ingredient.unit === 'pc') return { netFils: PIECE[ingredient.key] ?? 100, qty: 1_000 }
  return { netFils: OWN[ingredient.key] ?? BY_CATEGORY[ingredient.category], qty: 1_000_000 }
}
