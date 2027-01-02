import type { Ctx } from '../../../platform/context.ts'

/** Of these dishes, the ones the venue marked as made for children. */
export async function childrenDishes(ctx: Ctx, menuItemIds: readonly string[]): Promise<Set<string>> {
  if (menuItemIds.length === 0) return new Set()
  const rows = await ctx.tx
    .selectFrom('catalog.item')
    .select('id')
    .where('id', 'in', menuItemIds)
    .where('forChildren', '=', true)
    .execute()
  return new Set(rows.map((r) => r.id))
}
