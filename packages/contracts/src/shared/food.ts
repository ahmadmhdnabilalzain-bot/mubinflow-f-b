import { z } from 'zod'

/** Allergens that must be declared (GSO 9 list, as used by UAE municipalities). */
export const ALLERGENS = [
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soy',
  'milk',
  'tree_nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'molluscs',
  'lupin',
] as const
export const Allergen = z.enum(ALLERGENS)
export type Allergen = z.infer<typeof Allergen>

/** Claims a dish can carry on the menu. */
export const DIETS = [
  'halal',
  'vegetarian',
  'vegan',
  'gluten_free',
  'dairy_free',
  'keto',
  'healthy',
  'spicy',
] as const
export const Diet = z.enum(DIETS)
export type Diet = z.infer<typeof Diet>

/**
 * Plain words for things people like to avoid, such as "onion". Dishes list what they contain,
 * options say what they remove, guests say what they avoid. Lower case, English, underscores.
 */
export const FoodTag = z.string().regex(/^[a-z][a-z_]{1,39}$/)

/** What kind of thing is sold. Drives reports, age checks and where it may be served. */
export const ITEM_TYPES = ['food', 'drink', 'alcohol', 'shisha', 'retail', 'service'] as const
export const ItemType = z.enum(ITEM_TYPES)
export type ItemType = z.infer<typeof ItemType>

/** Where a dish is made. A branch's kitchen stations each take one or more of these. */
export const PREP_AREAS = [
  'kitchen',
  'grill',
  'fryer',
  'cold',
  'pizza',
  'pastry',
  'coffee',
  'bar',
  'shisha',
  'none',
] as const
export const PrepArea = z.enum(PREP_AREAS)
export type PrepArea = z.infer<typeof PrepArea>

export const VatCategory = z.enum(['S', 'Z', 'E', 'O'])
