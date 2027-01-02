import type { Ctx } from '../../../platform/context.ts'
import { type Sold, usableQuantities } from '../domain/recipes.ts'
import { loadBook } from './book.ts'

export interface DishRecipe {
  ingredients: { name: string; nameAr: string | null; qty: number; unit: string }[]
  method: string | null
}

/**
 * What goes into a dish as it was ordered, for the cook: sizes, extras and things left out counted, prepared items
 * named as they are, packaging not listed. Holds no cost, so anybody who may cook may see it.
 */
export async function recipeAsOrdered(ctx: Ctx, sold: Sold): Promise<DishRecipe> {
  const book = await loadBook(ctx)
  const amounts = usableQuantities(book, sold) ?? new Map<string, number>()
  const ingredients = [...amounts].flatMap(([id, qty]) => {
    const found = book.ingredients.get(id)
    if (!found || found.packaging) return []
    return [{ name: found.name, nameAr: found.nameAr, qty, unit: found.baseUnit }]
  })
  const method = sold.menuItemId ? (book.recipes.get(`item:${sold.menuItemId}`)?.method ?? null) : null
  return { ingredients, method }
}
