import type { insightsApi, QueryOf, WhatIfResult } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { costsIf, ingredientIndex } from '../../stock/index.ts'
import { outcome } from '../domain/what-if.ts'
import { branchesFor } from './access.ts'
import { tradingDay } from './signals.ts'
import { GROUP_TYPES, within } from './totals.ts'

/** Four weeks: every weekday four times. */
const DAYS = 28
const NEEDED_DAYS = 7

export async function whatIf(ctx: Ctx, input: QueryOf<typeof insightsApi.whatIf>): Promise<WhatIfResult> {
  const allowed = await branchesFor(ctx, 'stock.view_cost', input.branchId)
  const today = await tradingDay(ctx, allowed[0]?.id as string)
  const scope = { from: addDays(today, -DAYS), to: addDays(today, -1), branchIds: allowed.map((b) => b.id) }
  const types = [...GROUP_TYPES.food, ...GROUP_TYPES.drinks]
  const { rows } = await sql<{ item: string; name: string; nameAr: string | null; qty: string; net: string }>`
    select l.menu_item_id as item, max(l.name) as name, max(l.name_ar) as "nameAr",
      sum(l.qty) as qty, sum(l.net_fils) as net
    from insights.sale_line l
    join insights.sale s on s.id = l.sale_id and s.order_id is not null
    where ${within(scope, 'l')} and l.menu_item_id is not null and l.type = any(${types})
    group by 1`.execute(ctx.tx)
  const trading = await sql<{ days: string }>`
    select count(distinct s.business_day) as days from insights.sale s
    where ${within(scope, 's')} and s.order_id is not null`.execute(ctx.tx)
  const tradingDays = Number(trading.rows[0]?.days ?? 0)

  const costs = await costsIf(ctx, {
    ...(input.ingredientId && input.ingredientBp
      ? { ingredientBp: new Map([[input.ingredientId, input.ingredientBp]]) }
      : {}),
    ...(input.portionId && input.portionBp
      ? { portionBp: new Map([[input.portionId, input.portionBp]]) }
      : {}),
  })
  const priceChange = (id: string) => (!input.priceId || input.priceId === id ? (input.priceBp ?? 0) : 0)

  const total = { salesFils: 0, salesIfFils: 0, costFils: 0, costIfFils: 0, changeFils: 0 }
  const dishes: WhatIfResult['dishes'] = []
  let withoutRecipe = 0
  for (const row of rows) {
    const qty = Number(row.qty)
    if (qty <= 0) continue
    const cost = costs.get(row.item)
    if (!cost) {
      withoutRecipe += 1
      continue
    }
    const netFils = Number(row.net)
    const result = outcome(
      { qty, netFils, costFils: cost.costFils, costIfFils: cost.costIfFils },
      priceChange(row.item),
    )
    total.salesFils += netFils
    total.salesIfFils += result.salesIfFils
    total.costFils += result.totalCostFils
    total.costIfFils += result.totalCostIfFils
    total.changeFils += result.changeFils
    const { salesIfFils: _, totalCostFils: __, totalCostIfFils: ___, ...perPortion } = result
    dishes.push({
      id: row.item,
      name: row.name,
      nameAr: row.nameAr,
      qty,
      costFils: cost.costFils,
      costIfFils: cost.costIfFils,
      incomplete: cost.incomplete,
      ...perPortion,
    })
  }
  // What the change touches most comes first, and then what sells most.
  dishes.sort((a, b) => Math.abs(b.changeFils) - Math.abs(a.changeFils) || b.qty - a.qty)
  return {
    days: DAYS,
    tradingDays,
    enough: tradingDays >= NEEDED_DAYS,
    needed: NEEDED_DAYS,
    ingredients: (await ingredientIndex(ctx))
      .filter((i) => i.status === 'active')
      .map((i) => ({ id: i.id, name: i.name, nameAr: i.nameAr })),
    dishes,
    total,
    withoutRecipe,
  }
}
