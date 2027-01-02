import type { Allergen } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import type { RecipeMark, RecipeMarks } from '../../../platform/recipe-marks.ts'
import { allIngredients } from '../domain/recipes.ts'
import { loadBook } from './book.ts'

/** What each recipe's ingredients carry, prepared items included. */
export async function dishMarks(ctx: Ctx): Promise<RecipeMarks> {
  const book = await loadBook(ctx)
  const items = new Map<string, RecipeMark>()
  const options = new Map<string, RecipeMark>()
  for (const [key, recipe] of book.recipes) {
    const [kind, id] = key.split(':')
    const into = kind === 'item' ? items : kind === 'option' ? options : null
    if (!into || !id) continue
    const used = [...allIngredients(book, recipe.lines)].flatMap((i) => book.ingredients.get(i) ?? [])
    into.set(id, {
      allergens: [...new Set(used.flatMap((i) => i.allergens as Allergen[]))].sort(),
      pork: used.some((i) => i.containsPork),
      alcohol: used.some((i) => i.category === 'alcohol'),
    })
  }
  return { items, options }
}
