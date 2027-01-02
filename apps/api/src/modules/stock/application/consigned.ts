import type { Ctx } from '../../../platform/context.ts'
import { mergedInto } from './merged.ts'

/** Notes what a delivery, a bill or a return changes about how much on the shelves is the supplier's. */
export async function noteConsigned(
  ctx: Ctx,
  sourceId: string,
  lines: readonly { ingredientId: string; qty: number; lineKey: string }[],
): Promise<void> {
  if (lines.length === 0) return
  await ctx.tx
    .insertInto('stock.consigned')
    .values(
      lines.map((l) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        sourceId,
        ...l,
      })),
    )
    .onConflict((c) => c.doNothing())
    .execute()
}

/** Per ingredient, what was delivered on consignment here and is neither billed nor given back. */
export async function consignedHere(ctx: Ctx): Promise<Map<string, number>> {
  const rows = await ctx.tx
    .selectFrom('stock.consigned')
    .select((eb) => ['ingredientId', eb.fn.sum<string>('qty').as('qty')])
    .where('branchId', '=', ctx.branch)
    .groupBy('ingredientId')
    .execute()
  const merged = await mergedInto(ctx)
  const out = new Map<string, number>()
  for (const r of rows) {
    const id = merged.get(r.ingredientId) ?? r.ingredientId
    out.set(id, (out.get(id) ?? 0) + Number(r.qty))
  }
  return out
}
