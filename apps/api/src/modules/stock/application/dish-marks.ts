import type { Allergen, RecipeLine } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import type { RecipeMark, RecipeMarks } from '../../../platform/recipe-marks.ts'
import { allIngredients, type Book } from '../domain/recipes.ts'
import { inForce } from './book.ts'

/**
 * What each recipe's ingredients carry, prepared items included. Two statements, because it is asked whenever a
 * menu is read or an order is taken: the rest of the recipe book is about money and is not needed.
 */
export async function dishMarks(ctx: Ctx): Promise<RecipeMarks> {
  const versions = await ctx.tx
    .selectFrom('stock.recipeVersion')
    .distinctOn(['kind', 'targetId'])
    .select(['kind', 'targetId', 'lines'])
    .where(inForce(ctx))
    .orderBy('kind')
    .orderBy('targetId')
    .orderBy('effectiveFrom', (order) => order.desc().nullsLast())
    .orderBy('version', 'desc')
    .orderBy('id', 'desc')
    .execute()
  const items = new Map<string, RecipeMark>()
  const options = new Map<string, RecipeMark>()
  if (versions.length === 0) return { items, options }
  const ingredients = new Map(
    (
      await ctx.tx
        .selectFrom('stock.ingredient')
        .select(['id', 'kind', 'category', 'allergens', 'containsPork'])
        .execute()
    ).map((i) => [i.id, i]),
  )
  const prepared = new Map(
    versions.filter((v) => v.kind === 'prep').map((v) => [v.targetId, v.lines as unknown as RecipeLine[]]),
  )
  const book = {
    ingredient: (id: string) => ingredients.get(id),
    recipe: (_kind: string, id: string) => {
      const lines = prepared.get(id)
      return lines ? { lines } : undefined
    },
  } as unknown as Book
  for (const version of versions) {
    const into = version.kind === 'item' ? items : version.kind === 'option' ? options : null
    if (!into) continue
    const used = [...allIngredients(book, version.lines as unknown as RecipeLine[])].flatMap(
      (id) => ingredients.get(id) ?? [],
    )
    into.set(version.targetId, {
      allergens: [...new Set(used.flatMap((i) => i.allergens as Allergen[]))].sort(),
      pork: used.some((i) => i.containsPork),
      alcohol: used.some((i) => i.category === 'alcohol'),
    })
  }
  return { items, options }
}
