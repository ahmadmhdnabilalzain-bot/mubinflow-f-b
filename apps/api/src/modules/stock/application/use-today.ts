/**
 * Cook this, not that: what on the shelf spoils within two days, and the dishes that would use it, with a price to
 * offer them at. Publishing the offer is the menu's business.
 */
import type { UseToday } from '@mubinflow/contracts'
import { addDays, costOf, localDate, microToFils } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { blockedStock } from '../../compliance/index.ts'
import { fromStock, price, usableQuantities } from '../domain/recipes.ts'
import { specialPrice } from '../domain/special.ts'
import { withoutVat } from '../domain/stock.ts'
import { bookInUse } from './substitutes.ts'

const DAYS_AHEAD = 2
const DISHES_EACH = 4

export async function useToday(ctx: Ctx): Promise<UseToday> {
  const today = localDate(ctx.now)
  const blocked = await blockedStock(ctx)
  const batches = await ctx.tx
    .selectFrom('stock.level as l')
    .innerJoin('stock.batch as b', 'b.id', 'l.batchId')
    .select((eb) => ['b.id', 'b.ingredientId', 'b.expiresOn', eb.fn.sum<string>('l.qty').as('qty')])
    .where('l.branchId', '=', ctx.branch)
    .where('b.expiresOn', '<=', addDays(today, DAYS_AHEAD))
    // Past its date is thrown away, not cooked.
    .where('b.expiresOn', '>=', today)
    .groupBy(['b.id', 'b.ingredientId', 'b.expiresOn'])
    .execute()
  const spoiling = Map.groupBy(
    batches.filter((b) => Number(b.qty) > 0 && !blocked.has(b.id)),
    (b) => b.ingredientId,
  )
  if (spoiling.size === 0) return []
  const book = await bookInUse(ctx)
  const dishes = (await itemIndex(ctx))
    .filter((i) => i.status === 'active' && i.soldBy === 'portion' && i.priceFils > 0)
    .flatMap((item) => {
      const wanted = usableQuantities(book, { menuItemId: item.id, qty: 1_000, options: [] })
      if (!wanted?.size) return []
      const priced = price(book, wanted, book.unit)
      return { item, needs: fromStock(book, wanted), priced }
    })
  return [...spoiling]
    .map(([ingredientId, own]) => {
      const facts = book.ingredients.get(ingredientId)
      const qty = own.reduce((s, b) => s + Number(b.qty), 0)
      const cost = book.unit(ingredientId).cost
      return {
        ingredientId,
        name: facts?.name ?? '',
        nameAr: facts?.nameAr ?? null,
        baseUnit: (facts?.baseUnit ?? 'g') as UseToday[number]['baseUnit'],
        qty,
        expiresOn: own.map((b) => b.expiresOn as string).sort()[0] as string,
        valueFils: microToFils(costOf(qty, cost)),
        dishes: dishes
          .flatMap((dish) => {
            const need = dish.needs.get(ingredientId)
            if (!need) return []
            const costFils = microToFils(dish.priced.totalMicro)
            const specialFils = specialPrice(dish.item.priceFils, costFils)
            return {
              menuItemId: dish.item.id,
              name: dish.item.name,
              nameAr: dish.item.nameAr,
              need,
              portions: Math.floor(qty / need),
              priceFils: dish.item.priceFils,
              specialFils,
              marginFils: withoutVat(specialFils) - costFils,
              incomplete: dish.priced.incomplete,
            }
          })
          // What uses most of it for each plate comes first.
          .toSorted((a, b) => b.need - a.need || b.marginFils - a.marginFils)
          .slice(0, DISHES_EACH)
          .map(({ need: _need, ...dish }) => dish),
      }
    })
    .toSorted((a, b) => a.expiresOn.localeCompare(b.expiresOn) || b.valueFils - a.valueFils)
}
