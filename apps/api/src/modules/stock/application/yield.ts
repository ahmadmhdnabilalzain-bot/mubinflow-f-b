import type { YieldBook, YieldInput } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { TESTS_COUNTED, usableShare } from '../domain/yield.ts'
import { stockList } from './ingredients.ts'

/** The weighings of one bought ingredient, the share they show and what it does to its cost. */
export async function yieldBook(ctx: Ctx, ingredientId: string): Promise<YieldBook> {
  const [item] = await stockList(ctx, [ingredientId])
  if (!item) throw notFound('Ingredient')
  const tests = await ctx.tx
    .selectFrom('stock.yieldTest')
    .select(['id', 'at', 'byName', 'inQty', 'outQty', 'note'])
    .where('branchId', '=', ctx.branch)
    .where('ingredientId', '=', ingredientId)
    .orderBy('at', 'desc')
    .limit(20)
    .execute()
  const list = tests.map((t) => ({ ...t, inQty: Number(t.inQty), outQty: Number(t.outQty) }))
  const suggestedBp = usableShare(list.slice(0, TESTS_COUNTED))
  // A kilo that loses half costs twice as much per usable kilo. Only for those who may see costs.
  const perUsable = (bp: number | null) =>
    item.unitCostMicro === null || bp === null ? null : Math.round((item.unitCostMicro * 10_000) / bp)
  return {
    usableBp: item.usableBp,
    suggestedBp,
    usableCostMicro: perUsable(item.usableBp),
    suggestedCostMicro: perUsable(suggestedBp),
    tests: list.map((t) => ({ ...t, usableBp: usableShare([t]) ?? 10_000 })),
  }
}

async function requireBought(ctx: Ctx, ingredientId: string) {
  const found = await ctx.tx
    .selectFrom('stock.ingredient')
    .select(['name', 'kind', 'usableBp'])
    .where('id', '=', ingredientId)
    .executeTakeFirst()
  if (!found) throw notFound('Ingredient')
  if (found.kind !== 'bought')
    throw invalid('yield_bought_only', 'Weigh what is bought, not what you prepare')
  return found
}

export async function recordYield(ctx: Ctx, ingredientId: string, input: YieldInput): Promise<YieldBook> {
  await requireBought(ctx, ingredientId)
  if (input.outQty > input.inQty) {
    throw invalid('yield_more_than_in', 'No more can come out than went in')
  }
  await ctx.tx
    .insertInto('stock.yieldTest')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      ingredientId,
      inQty: input.inQty,
      outQty: input.outQty,
      note: input.note || null,
      byName: ctx.actor.name,
      at: ctx.now.toISOString(),
      sendingKey: input.sendingKey,
    })
    // The same weighing sent again is one weighing.
    .onConflict((c) => c.columns(['companyId', 'sendingKey']).doNothing())
    .execute()
  await ctx.audit('stock.yield_tested', { entity: 'ingredient', entityId: ingredientId })
  await ctx.live('stock')
  return yieldBook(ctx, ingredientId)
}

/** Puts the weighed share into the ingredient, and with it into every dish cost and every deduction from now on. */
export async function applyYield(ctx: Ctx, ingredientId: string, usableBp: number): Promise<YieldBook> {
  await ctx.lock('stock.ingredients')
  const old = await requireBought(ctx, ingredientId)
  await ctx.tx.updateTable('stock.ingredient').set({ usableBp }).where('id', '=', ingredientId).execute()
  await ctx.audit('stock.yield_applied', {
    entity: 'ingredient',
    entityId: ingredientId,
    details: { name: old.name, from: old.usableBp, to: usableBp },
  })
  await ctx.live('stock', { branchId: null })
  return yieldBook(ctx, ingredientId)
}
