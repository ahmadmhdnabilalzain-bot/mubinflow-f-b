import type { Allergen } from '@mubinflow/contracts'
import type { Ctx } from './context.ts'

/** What a recipe's ingredients say about the dish or the extra made from it. */
export interface RecipeMark {
  allergens: readonly Allergen[]
  pork: boolean
  alcohol: boolean
}

export interface RecipeMarks {
  items: ReadonlyMap<string, RecipeMark>
  options: ReadonlyMap<string, RecipeMark>
}

type Source = (ctx: Ctx) => Promise<RecipeMarks>
let source: Source | null = null

/**
 * The module that keeps recipes says here what their ingredients carry, so that a dish is marked without anybody
 * ticking it. Marks are only ever added to what the item itself says.
 */
export function useRecipeMarks(marks: Source): void {
  source = marks
}

export const recipeMarks = async (ctx: Ctx): Promise<RecipeMarks> =>
  source ? source(ctx) : { items: new Map(), options: new Map() }
