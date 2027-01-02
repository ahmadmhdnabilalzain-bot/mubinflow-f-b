import { ALLERGENS, type Allergen, type Diet, type ItemType } from '@mubinflow/contracts'
import { ingredientOf } from './ingredients.ts'
import type { LibraryDish, Source } from './types.ts'

export interface DishFacts {
  type: ItemType
  allergens: Allergen[]
  diets: Diet[]
  containsPork: boolean
  containsAlcohol: boolean
  /** Energy of one portion, worked out from the recipe. A starting point a person confirms. */
  calories: number
}

const NOT_FOR_VEGETARIANS: readonly Source[] = ['meat', 'pork', 'seafood', 'gelatine']
const NOT_FOR_VEGANS: readonly Source[] = [...NOT_FOR_VEGETARIANS, 'dairy', 'egg', 'honey']
const DRINK_COURSES: readonly string[] = ['hot_drink', 'cold_drink', 'juice', 'mocktail', 'cocktail']

/**
 * Everything that follows from the recipe, so that the words on a dish can never disagree with what is in it. Claims
 * the recipe cannot show, such as spicy, come from the entry.
 */
export function factsOf(dish: LibraryDish): DishFacts {
  const lines = dish.recipe.map((line) => ({ ...line, is: ingredientOf(line.ingredient) }))
  const sources = new Set(lines.flatMap((l) => l.is.sources))
  const allergens = new Set(lines.flatMap((l) => l.is.allergens))
  const containsAlcohol = lines.some((l) => l.is.category === 'alcohol')
  const shisha = dish.course === 'shisha'
  const diets: Diet[] = []
  if (!shisha && !containsAlcohol) {
    if (!NOT_FOR_VEGETARIANS.some((s) => sources.has(s))) diets.push('vegetarian')
    if (!NOT_FOR_VEGANS.some((s) => sources.has(s))) diets.push('vegan')
  }
  diets.push(...dish.claims)
  const kcal = lines.reduce((sum, l) => sum + (l.qty * l.is.kcal) / (l.is.unit === 'pc' ? 1 : 100), 0)
  return {
    type: shisha
      ? 'shisha'
      : containsAlcohol
        ? 'alcohol'
        : DRINK_COURSES.includes(dish.course)
          ? 'drink'
          : 'food',
    allergens: ALLERGENS.filter((a) => allergens.has(a)),
    diets,
    containsPork: sources.has('pork'),
    containsAlcohol,
    calories: shisha ? 0 : Math.round(kcal),
  }
}
