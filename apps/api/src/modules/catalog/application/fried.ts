import type { Ctx } from '../../../platform/context.ts'

/** The dishes the menu says are made in a fryer. */
export async function friedDishes(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.tx.selectFrom('catalog.item').select('id').where('prepArea', '=', 'fryer').execute()
  return rows.map((r) => r.id)
}
