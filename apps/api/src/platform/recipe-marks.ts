import type { Allergen } from '@mubinflow/contracts'
import type { Ctx } from './context.ts'
import { once } from './remember.ts'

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

/** Asked by several parts of one request: read once, until a recipe or an ingredient is written. */
export const recipeMarks = (ctx: Ctx): Promise<RecipeMarks> =>
  once(ctx.tx, 'stock.recipe_version', 'marks', async () =>
    source ? source(ctx) : { items: new Map(), options: new Map() },
  )
