/**
 * Is what is being paid well above what was usually paid? And which dishes would then cost more than they should?
 */
import type { PriceCheck } from '@mubinflow/contracts'
import { microToFils, unitCostFrom } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { allIngredients, price, unitCosts, usableQuantities } from '../domain/recipes.ts'
import { withoutVat } from '../domain/stock.ts'
import { costingSettings, loadBook } from './book.ts'
import { mergedInto } from './merged.ts'

const LOOK_BACK = 3

/** What the last three bills of an ingredient came to, per unit, leaving out the bill being looked at. */
async function usualCost(ctx: Ctx, ingredientId: string, billId: string | null): Promise<number | null> {
  const merged = await mergedInto(ctx)
  const ids = [ingredientId, ...[...merged].flatMap(([from, into]) => (into === ingredientId ? [from] : []))]
  let query = ctx.tx
    .selectFrom('stock.priceNet')
    .select((eb) => [eb.fn.sum<string>('netFils').as('net'), eb.fn.sum<string>('qty').as('qty')])
    .where('ingredientId', 'in', ids)
    .where('source', '=', 'bill')
    .groupBy('sourceId')
    .orderBy((eb) => eb.fn.max('date'), 'desc')
    .orderBy((eb) => eb.fn.max('createdAt'), 'desc')
    .limit(LOOK_BACK)
  if (billId) query = query.where('sourceId', '<>', billId)
  const bills = await query.execute()
  const sum = (of: 'net' | 'qty') => bills.reduce((s, b) => s + Number(b[of]), 0)
  return sum('qty') > 0 ? unitCostFrom(sum('net'), sum('qty')) : null
}

export async function checkPrice(
  ctx: Ctx,
  asked: { ingredientId: string; qty: number; netFils: number; billId?: string | null | undefined },
): Promise<PriceCheck> {
  const ingredientId = (await mergedInto(ctx)).get(asked.ingredientId) ?? asked.ingredientId
  const unitCostMicro = unitCostFrom(asked.netFils, asked.qty)
  const usual = await usualCost(ctx, ingredientId, asked.billId ?? null)
  const riseBp = usual ? Math.round(((unitCostMicro - usual) * 10_000) / usual) : null
  const { billRiseBp, targetCostBp } = await costingSettings(ctx)
  const dearer = riseBp !== null && riseBp > billRiseBp
  const result: PriceCheck = { unitCostMicro, usualUnitCostMicro: usual, riseBp, dearer, dishes: [] }
  if (!dearer) return result

  // Each dish that holds the ingredient, costed as if this price stays.
  const book = await loadBook(ctx)
  const now = unitCosts(book, (id) => (id === ingredientId ? unitCostMicro : book.bought(id)))
  for (const item of await itemIndex(ctx)) {
    const recipe = item.status === 'active' ? book.recipe('item', item.id) : undefined
    const net = withoutVat(item.priceFils)
    if (!recipe || net <= 0 || !allIngredients(book, recipe.lines).has(ingredientId)) continue
    const byWeight = item.soldBy === 'weight'
    const usable = usableQuantities(book, {
      menuItemId: item.id,
      qty: byWeight ? 1_000_000 : 1_000,
      byWeight,
      options: [],
    })
    if (!usable) continue
    const share = (unit: typeof now) =>
      Math.round((microToFils(price(book, usable, unit).totalMicro) * 10_000) / net)
    const costBp = share(now)
    if (costBp > targetCostBp) {
      result.dishes.push({
        menuItemId: item.id,
        name: item.name,
        nameAr: item.nameAr,
        costBp,
        wasCostBp: share(book.unit),
      })
    }
  }
  result.dishes.sort((a, b) => b.costBp - a.costBp)
  return result
}

/** Says so once for each ingredient of a bill that came in well above the usual. */
export async function alertDearBill(
  ctx: Ctx,
  billId: string,
  lines: readonly { ingredientId: string; qty: number; netFils: number }[],
): Promise<void> {
  const byIngredient = Map.groupBy(lines, (l) => l.ingredientId)
  for (const [ingredientId, own] of byIngredient) {
    const qty = own.reduce((s, l) => s + l.qty, 0)
    const netFils = own.reduce((s, l) => s + l.netFils, 0)
    const found = await checkPrice(ctx, { ingredientId, qty, netFils, billId })
    if (!found.dearer) continue
    const ingredient = await ctx.tx
      .selectFrom('stock.ingredient')
      .select(['name', 'nameAr'])
      .where('id', '=', ingredientId)
      .executeTakeFirst()
    if (!ingredient) continue
    const names = found.dishes.slice(0, 3)
    await ctx.notify({
      kind: found.dishes.length ? 'stock.bill_dearer_dishes' : 'stock.bill_dearer',
      severity: 'warning',
      branchId: null,
      params: {
        name: ingredient.name,
        nameAr: ingredient.nameAr ?? ingredient.name,
        percent: Math.round((found.riseBp ?? 0) / 100),
        count: found.dishes.length,
        dishes: names.map((d) => d.name).join(', '),
        dishesAr: names.map((d) => d.nameAr ?? d.name).join('، '),
      },
      link: found.dishes.length ? '/stock/price-shock' : '/stock/recipes',
      permission: 'stock.view_cost',
      dedupeKey: `stock.bill_dearer:${billId}:${ingredientId}`,
    })
  }
}
