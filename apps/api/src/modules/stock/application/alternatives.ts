/**
 * What else can I use: when something cannot be had, what would do instead, the allergens it would add to each dish
 * and what it costs. Starting the swap is the substitutes' business.
 */
import type { Allergen, Alternatives } from '@mubinflow/contracts'
import { microToFils } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { itemIndex } from '../../catalog/index.ts'
import { byUsefulness, canStandIn } from '../domain/alternatives.ts'
import { allIngredients, price, usableQuantities } from '../domain/recipes.ts'
import { substituted } from '../domain/substitutes.ts'
import { type LoadedBook, loadBook } from './book.ts'
import { stockList } from './ingredients.ts'

const SAME = 10_000

export async function alternatives(ctx: Ctx, missingId: string): Promise<Alternatives> {
  const book = await loadBook(ctx)
  const missing = book.ingredients.get(missingId)
  if (!missing) throw notFound('Ingredient')
  const withCost = ctx.can('stock.view_cost')
  const rules = await ctx.tx
    .selectFrom('stock.substitute')
    .select(['id', 'substituteId', 'ratioBp'])
    .where('ingredientId', '=', missingId)
    .where('archived', '=', false)
    .execute()
  const agreed = new Map(rules.map((r) => [r.substituteId, r]))
  const items = (await itemIndex(ctx)).filter((i) => i.status === 'active')
  const recipesOf = (from: LoadedBook, item: (typeof items)[number]) => [
    ...(from.recipe('item', item.id)?.lines ?? []),
    ...item.options.flatMap((o) => from.recipe('option', o.id)?.lines ?? []),
  ]
  const using = items.filter((item) => allIngredients(book, recipesOf(book, item)).has(missingId))
  const costOfDish = (from: LoadedBook, item: (typeof items)[number]) => {
    const byWeight = item.soldBy === 'weight'
    const sold = { menuItemId: item.id, qty: byWeight ? 1_000_000 : 1_000, byWeight, options: [] }
    const usable = usableQuantities(from, sold)
    if (!usable) return null
    const priced = price(from, usable, from.unit)
    // A cost with something never bought in it would be too low, so none is given.
    return priced.incomplete ? null : microToFils(priced.totalMicro)
  }
  const unitCost = (id: string) => {
    const known = book.unit(id)
    return known.missing.length ? null : known.cost
  }
  const usual = unitCost(missingId)
  const found: (Alternatives['alternatives'][number] & {
    id: string
    category: string
    baseUnit: string
    agreed: boolean
    adds: number
  })[] = []
  for (const row of await stockList(ctx)) {
    const rule = agreed.get(row.id)
    const other = { id: row.id, category: row.category, baseUnit: row.baseUnit, agreed: rule !== undefined }
    if (row.status !== 'active' || !canStandIn({ ...missing, id: missingId }, other)) continue
    const ratioBp = rule?.ratioBp ?? SAME
    const swapped = substituted(book, [{ from: missingId, to: row.id, ratioBp, targets: [] }])
    const dishes = using.map((item) => {
      const inside = [...allIngredients(swapped, recipesOf(swapped, item))]
      const allergens = new Set(
        inside.flatMap((id) => (book.ingredients.get(id)?.allergens ?? []) as Allergen[]),
      )
      return {
        menuItemId: item.id,
        name: item.name,
        nameAr: item.nameAr,
        // What the menu does not already say.
        adds: [...allergens].filter((a) => !item.allergens.includes(a)).sort(),
        costFils: withCost ? costOfDish(book, item) : null,
        costWithFils: withCost ? costOfDish(swapped, item) : null,
      }
    })
    const cost = withCost ? unitCost(row.id) : null
    const onHandQty = Math.max(0, row.onHandQty - row.blockedQty)
    found.push({
      ...other,
      ingredientId: row.id,
      name: row.name,
      nameAr: row.nameAr,
      allergens: row.allergens,
      onHandQty,
      unitCostMicro: cost,
      // Per unit of what is replaced, so the ratio counts.
      costChangeBp:
        cost === null || !usual ? null : Math.round((((cost * ratioBp) / SAME - usual) * SAME) / usual),
      ruleId: rule?.id ?? null,
      ratioBp,
      dishes,
      adds: new Set(dishes.flatMap((d) => d.adds)).size,
    })
  }
  return {
    ingredient: {
      id: missingId,
      name: missing.name,
      nameAr: missing.nameAr,
      baseUnit: missing.baseUnit as Alternatives['ingredient']['baseUnit'],
    },
    dishes: using.length,
    alternatives: found
      .sort(byUsefulness)
      .map(({ id: _, category: __, baseUnit: ___, agreed: ____, adds: _____, ...one }) => one),
  }
}
