/**
 * The starter recipes of a new venue's sample menu, from the library, with example purchase prices so that the cost
 * of each dish shows at once. Marked as examples until the venue's own supplier bills arrive.
 */
import { examplePriceOf, ingredientOf, libraryDish } from '@mubinflow/dish-library'
import type { Ctx } from '../../../platform/context.ts'
import { saveRecipe, setExamplePrice } from '../../stock/index.ts'
import { recipeFor } from '../domain/plan.ts'
import { chooseIngredients } from './add.ts'
import { ownIngredients } from './dishes.ts'

export async function starterRecipes(ctx: Ctx, wanted: readonly { itemId: string; key: string }[]) {
  const found = wanted.flatMap((w) => {
    const dish = libraryDish(w.key)
    return dish ? [{ itemId: w.itemId, dish }] : []
  })
  if (found.length === 0) return 0
  const before = new Set((await ownIngredients(ctx)).map((i) => i.id))
  const { chosen } = await chooseIngredients(
    ctx,
    found.map((f) => f.dish),
    [],
    { ingredients: [] },
    'create',
  )
  for (const [key, { own }] of chosen) {
    if (!before.has(own.id)) await setExamplePrice(ctx, own.id, examplePriceOf(ingredientOf(key)))
  }
  let saved = 0
  for (const { itemId, dish } of found) {
    const recipe = recipeFor(dish, chosen)
    if (recipe.lines.length === 0) continue
    await saveRecipe(ctx, 'item', itemId, {
      outputQty: 1_000,
      scaleBp: 10_000,
      method: null,
      lines: recipe.lines.map((l) => ({ ...l, mode: 'add', channels: [] })),
    })
    saved += 1
  }
  return saved
}
