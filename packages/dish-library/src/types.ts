import type { Allergen, Diet, PrepArea } from '@mubinflow/contracts'

/** Where a dish comes on a table. One drawing and one menu section belong to each. */
export const COURSES = [
  'breakfast',
  'starter',
  'soup',
  'salad',
  'main',
  'side',
  'bakery',
  'dessert',
  'hot_drink',
  'cold_drink',
  'juice',
  'mocktail',
  'cocktail',
  'shisha',
] as const
export type Course = (typeof COURSES)[number]

export const CUISINES = [
  'emirati',
  'gulf',
  'levantine',
  'egyptian',
  'iranian',
  'turkish',
  'indian',
  'pakistani',
  'filipino',
  'italian',
  'american',
  'japanese',
  'chinese',
  'thai',
  'international',
  'cafe',
] as const
export type Cuisine = (typeof CUISINES)[number]

/** What an ingredient comes from, which decides what may be claimed about a dish. */
export type Source = 'meat' | 'pork' | 'seafood' | 'dairy' | 'egg' | 'honey' | 'gelatine'

export type IngredientCategory =
  | 'meat'
  | 'poultry'
  | 'seafood'
  | 'dairy'
  | 'vegetables'
  | 'fruit'
  | 'dry'
  | 'bakery'
  | 'drinks'
  | 'alcohol'
  | 'shisha'
  | 'other'

export interface LibraryIngredient {
  key: string
  name: string
  nameAr: string
  category: IngredientCategory
  /** Grams, millilitres or pieces. */
  unit: 'g' | 'ml' | 'pc'
  /** Energy in 100 g or 100 ml, or in one piece. */
  kcal: number
  /** Share that is used after peeling and trimming, in basis points. */
  usableBp: number
  allergens: readonly Allergen[]
  sources: readonly Source[]
  /** Usual weight of one piece in grams, for venues that count what we weigh and the other way round. */
  gramsPerPiece: number | null
  /** Other names the venue may already use for it, in any language. */
  aliases: readonly string[]
}

export interface RecipeEntry {
  ingredient: string
  /** Usable quantity in one portion, in the ingredient's unit. */
  qty: number
}

export interface LibraryDish {
  /** Permanent: menu items remember it. */
  key: string
  name: string
  nameAr: string
  /** Other spellings and names, for the search. */
  aliases: readonly string[]
  course: Course
  cuisine: Cuisine
  description: string
  descriptionAr: string
  prepArea: PrepArea
  prepMinutes: number
  /** Claims beyond what the recipe itself shows, such as spicy or healthy. */
  claims: readonly Diet[]
  recipe: readonly RecipeEntry[]
}
