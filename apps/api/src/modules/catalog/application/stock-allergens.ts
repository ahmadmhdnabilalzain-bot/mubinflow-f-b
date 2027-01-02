import type { Allergen } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { once } from '../../../platform/remember.ts'

/**
 * Says which allergens dishes carry on top of their own in this branch, because the kitchen is using something else.
 * Replaces what was said before.
 */
export async function setStockAllergens(
  ctx: Ctx,
  added: ReadonlyMap<string, readonly Allergen[]>,
): Promise<void> {
  const before = await stockAllergens(ctx)
  for (const itemId of new Set([...before.keys(), ...added.keys()])) {
    const allergens = [...(added.get(itemId) ?? [])].sort()
    if (allergens.join() === (before.get(itemId) ?? []).join()) continue
    await ctx.tx
      .insertInto('catalog.stockAllergen')
      .values({
        id: sql<string>`platform.stable_id('catalog.stock_allergen', ${ctx.branch}::text, ${itemId}::text)`,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        itemId,
        allergens,
      })
      .onConflict((c) => c.columns(['branchId', 'itemId']).doUpdateSet({ allergens }))
      .execute()
  }
  await ctx.live('catalog')
}

export async function stockAllergens(ctx: Ctx): Promise<Map<string, Allergen[]>> {
  if (!ctx.branchId) return new Map()
  const branchId = ctx.branchId
  const rows = await once(ctx.tx, 'catalog.stockAllergen', `${ctx.companyId} ${branchId}`, () =>
    ctx.tx
      .selectFrom('catalog.stockAllergen')
      .select(['itemId', 'allergens'])
      .where('branchId', '=', branchId)
      .execute(),
  )
  return new Map(rows.filter((r) => r.allergens.length > 0).map((r) => [r.itemId, r.allergens as Allergen[]]))
}
