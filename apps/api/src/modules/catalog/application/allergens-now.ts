import type { Allergen } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { recipeMarks } from '../../../platform/recipe-marks.ts'
import { allergensWith } from '../domain/selection.ts'
import { stockAllergens } from './stock-allergens.ts'

/** A dish as it was ordered: the item and the options chosen on it. */
export interface OrderedDish {
  menuItemId: string | null
  optionIds: readonly string[]
}

/**
 * What the menu says today about dishes already ordered, stand-in ingredients of this branch included. Read
 * from the items themselves, so that a dish taken off the menu since is still answered for.
 */
export async function allergensNow(ctx: Ctx, dishes: readonly OrderedDish[]): Promise<Allergen[][]> {
  const itemIds = [...new Set(dishes.flatMap((d) => d.menuItemId ?? []))]
  const optionIds = [...new Set(dishes.flatMap((d) => d.optionIds))]
  const items = itemIds.length
    ? await ctx.tx.selectFrom('catalog.item').select(['id', 'allergens']).where('id', 'in', itemIds).execute()
    : []
  const options = optionIds.length
    ? await ctx.tx
        .selectFrom('catalog.option')
        .select(['id', 'addsAllergens', 'removesAllergens'])
        .where('id', 'in', optionIds)
        .execute()
    : []
  const itemOf = new Map(items.map((i) => [i.id, i.allergens as Allergen[]]))
  const optionOf = new Map(options.map((o) => [o.id, o]))
  const swapped = await stockAllergens(ctx)
  const recipes = await recipeMarks(ctx)
  return dishes.map((dish) => {
    const own = dish.menuItemId ? (itemOf.get(dish.menuItemId) ?? []) : []
    const chosen = dish.optionIds.flatMap((id) => {
      const o = optionOf.get(id)
      return o
        ? [
            {
              addsAllergens: o.addsAllergens as Allergen[],
              removesAllergens: o.removesAllergens as Allergen[],
            },
          ]
        : []
    })
    const extra = dish.menuItemId ? (swapped.get(dish.menuItemId) ?? []) : []
    const cooked = [
      ...(dish.menuItemId ? (recipes.items.get(dish.menuItemId)?.allergens ?? []) : []),
      ...dish.optionIds.flatMap((id) => recipes.options.get(id)?.allergens ?? []),
    ]
    return [...new Set([...allergensWith({ allergens: own }, chosen), ...cooked, ...extra])]
  })
}
