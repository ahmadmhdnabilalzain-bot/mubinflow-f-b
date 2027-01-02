import type { Ctx } from '../../../platform/context.ts'
import { type RecipeMarks, recipeMarks } from '../../../platform/recipe-marks.ts'

/** An item's row with what its recipe adds. */
export function marked<T extends { id: string; type: string; allergens: readonly string[] } & Flags>(
  item: T,
  marks: RecipeMarks,
): T {
  const recipe = marks.items.get(item.id)
  if (!recipe) return item
  return {
    ...item,
    allergens: [...new Set([...item.allergens, ...recipe.allergens])],
    containsPork: item.containsPork || recipe.pork,
    containsAlcohol: item.containsAlcohol || recipe.alcohol,
  }
}

interface Flags {
  containsPork: boolean
  containsAlcohol: boolean
}

/** Which of these dishes are alcoholic or hold pork, by their own marks or their recipe's. */
export async function marksOfItems(
  ctx: Ctx,
  ids: readonly string[],
): Promise<Map<string, { pork: boolean; alcohol: boolean }>> {
  if (ids.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('catalog.item')
    .select(['id', 'type', 'containsPork', 'containsAlcohol'])
    .where('id', 'in', ids)
    .execute()
  const { items } = await recipeMarks(ctx)
  return new Map(
    rows.map((row) => [
      row.id,
      {
        pork: row.containsPork || (items.get(row.id)?.pork ?? false),
        alcohol: row.containsAlcohol || row.type === 'alcohol' || (items.get(row.id)?.alcohol ?? false),
      },
    ]),
  )
}
