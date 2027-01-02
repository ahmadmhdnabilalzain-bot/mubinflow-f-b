/**
 * Price shock: which dishes a supplier's new price pushed past the cost target, and the menu price that repairs each.
 * Dishes are costed at what it costs to buy now, whatever costing method the reports use. Changing the price is the
 * menu's business.
 */
import type { PriceShock } from '@mubinflow/contracts'
import { addDays, localDate, microToFils } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { allIngredients, price, unitCosts, usableQuantities } from '../domain/recipes.ts'
import { priceShocks } from '../domain/shock.ts'
import { priceForTarget, withoutVat } from '../domain/stock.ts'
import { costingSettings, loadBook } from './book.ts'
import { mergedInto } from './merged.ts'

const WINDOW_DAYS = 30
/** Far enough back to hold the bills that show what was usual. */
const HISTORY_DAYS = 365

export async function priceShock(ctx: Ctx): Promise<PriceShock> {
  const { billRiseBp, targetCostBp } = await costingSettings(ctx)
  const today = localDate(ctx.now)
  const merged = await mergedInto(ctx)
  const prices = await ctx.tx
    .selectFrom('stock.priceNet')
    .select(['ingredientId', 'sourceId', 'date', 'qty', 'netFils', 'supplierName'])
    .where('source', '=', 'bill')
    .where('date', '>=', addDays(today, -HISTORY_DAYS))
    .orderBy('date')
    .orderBy('createdAt')
    .execute()
  const shocks = priceShocks(
    prices.map((p) => ({
      ingredientId: merged.get(p.ingredientId as string) ?? (p.ingredientId as string),
      billId: p.sourceId as string,
      date: p.date as string,
      qty: Number(p.qty),
      netFils: Number(p.netFils),
      supplierName: p.supplierName,
    })),
    addDays(today, -WINDOW_DAYS),
    billRiseBp,
  )
  const result: PriceShock = { targetCostBp, ingredients: [], dishes: [] }
  if (shocks.length === 0) return result

  const book = await loadBook(ctx)
  const asked = new Map(shocks.map((s) => [s.ingredientId, s]))
  const costsAt = (of: 'usualUnitCostMicro' | 'unitCostMicro') =>
    unitCosts(book, (id) => asked.get(id)?.[of] ?? book.bought(id))
  const before = costsAt('usualUnitCostMicro')
  const now = costsAt('unitCostMicro')

  const hit = new Set<string>()
  for (const item of await itemIndex(ctx)) {
    const recipe = item.status === 'active' ? book.recipe('item', item.id) : undefined
    const net = withoutVat(item.priceFils)
    if (!recipe || net <= 0) continue
    const inside = allIngredients(book, recipe.lines)
    const risen = shocks.filter((s) => inside.has(s.ingredientId)).map((s) => s.ingredientId)
    if (risen.length === 0) continue
    const byWeight = item.soldBy === 'weight'
    const usable = usableQuantities(book, {
      menuItemId: item.id,
      qty: byWeight ? 1_000_000 : 1_000,
      byWeight,
      options: [],
    })
    if (!usable) continue
    const costFils = microToFils(price(book, usable, now).totalMicro)
    const costBeforeFils = microToFils(price(book, usable, before).totalMicro)
    const share = (fils: number) => Math.round((fils * 10_000) / net)
    const costBp = share(costFils)
    const repairFils = priceForTarget(costFils, targetCostBp)
    // Only what the rise hurts: a dish still inside the target needs nothing.
    if (costBp <= targetCostBp || costFils <= costBeforeFils || repairFils <= item.priceFils) continue
    for (const id of risen) hit.add(id)
    result.dishes.push({
      menuItemId: item.id,
      name: item.name,
      nameAr: item.nameAr,
      soldBy: item.soldBy,
      priceFils: item.priceFils,
      costBeforeFils,
      costFils,
      costBeforeBp: share(costBeforeFils),
      costBp,
      repairFils,
      loses: costFils >= net,
      ingredientIds: risen,
    })
  }
  result.dishes.sort((a, b) => b.costBp - a.costBp)
  result.ingredients = shocks
    .filter((s) => hit.has(s.ingredientId))
    .map((s) => {
      const facts = book.ingredients.get(s.ingredientId)
      return {
        id: s.ingredientId,
        name: facts?.name ?? '',
        nameAr: facts?.nameAr ?? null,
        baseUnit: (facts?.baseUnit ?? 'g') as PriceShock['ingredients'][number]['baseUnit'],
        riseBp: s.riseBp,
        usualUnitCostMicro: s.usualUnitCostMicro,
        unitCostMicro: s.unitCostMicro,
        date: s.date,
        supplierName: s.supplierName,
      }
    })
  return result
}
