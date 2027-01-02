import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'

/** Notes a typical price for an ingredient that has never been bought. The first one said stays. */
export async function setExamplePrice(
  ctx: Ctx,
  ingredientId: string,
  price: { netFils: number; qty: number },
): Promise<void> {
  await ctx.tx
    .insertInto('stock.examplePrice')
    .values({
      id: sql<string>`platform.stable_id('stock.example_price', ${ctx.companyId}::text, ${ingredientId}::text)`,
      companyId: ctx.companyId,
      ingredientId,
      netFils: price.netFils,
      qty: price.qty,
    })
    .onConflict((c) => c.doNothing())
    .execute()
}
