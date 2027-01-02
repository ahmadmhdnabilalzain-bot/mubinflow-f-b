import type { MenuEngineering, Variance, VarianceRow } from '@mubinflow/contracts'
import { microToFils, roundDiv } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { menuGroups, withoutVat } from '../domain/stock.ts'
import { ingredientIndex } from './ingredients.ts'

/** What recipes say was used against what counting found, in money, biggest loss first. */
export async function variance(ctx: Ctx, period: { from: string; to: string }): Promise<Variance> {
  const rows = await ctx.tx
    .selectFrom('stock.movement')
    .select((eb) => [
      'ingredientId',
      'kind',
      eb.fn.sum<string>('qty').as('qty'),
      eb.fn.sum<string>('valueMicro').as('value'),
    ])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', period.from)
    .where('businessDay', '<=', period.to)
    .groupBy(['ingredientId', 'kind'])
    .execute()
  const counts = await ctx.tx
    .selectFrom('stock.movement')
    .select((eb) => eb.fn.count<string>('sourceId').distinct().as('n'))
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', 'count')
    .where('businessDay', '>=', period.from)
    .where('businessDay', '<=', period.to)
    .executeTakeFirstOrThrow()
  const names = new Map(
    (await ingredientIndex(ctx, [...new Set(rows.map((r) => r.ingredientId))])).map((i) => [i.id, i]),
  )
  const out: VarianceRow[] = [...Map.groupBy(rows, (r) => r.ingredientId)].flatMap(([id, kinds]) => {
    const i = names.get(id)
    if (!i) return []
    const qty = (...wanted: string[]) =>
      kinds.filter((k) => wanted.includes(k.kind)).reduce((s, k) => s + Number(k.qty), 0)
    const value = (kind: string) => microToFils(Number(kinds.find((k) => k.kind === kind)?.value ?? 0))
    return [
      {
        ingredientId: id,
        name: i.name,
        nameAr: i.nameAr,
        baseUnit: i.baseUnit,
        soldQty: -qty('sale', 'sale_reversed') || 0,
        preparedQty: -qty('production_out') || 0,
        wasteQty: -qty('waste') || 0,
        staffQty: -qty('staff_meal') || 0,
        differenceQty: qty('count'),
        differenceFils: value('count'),
        wasteFils: -value('waste') || 0,
      },
    ]
  })
  out.sort((a, b) => a.differenceFils - b.differenceFils || b.wasteFils - a.wasteFils)
  return {
    rows: out,
    missingFils: out.reduce((s, r) => s - Math.min(0, r.differenceFils), 0),
    wasteFils: out.reduce((s, r) => s + r.wasteFils, 0),
    counts: Number(counts.n),
  }
}

/** Popularity against margin, from what was sold and what it cost at the time. */
export async function menuEngineering(
  ctx: Ctx,
  period: { from: string; to: string },
): Promise<MenuEngineering> {
  const result = await sql<{
    menuItemId: string
    qty: string
    cost: string
    incomplete: boolean
    hasRecipe: boolean
  }>`
    select s.menu_item_id,
           sum(s.qty - v.qty) as qty,
           sum(s.cost_fils - round(s.cost_fils::numeric * v.qty / nullif(s.qty, 0))
             + round(r.micro / 10000.0)) as cost,
           bool_or(s.incomplete and r.rows = 0) as incomplete,
           bool_or(s.has_recipe) as has_recipe
    from stock.sale_line s
    cross join lateral (
      select least(coalesce(sum(qty), 0), s.qty)::bigint as qty from stock.sale_void
      where line_id = s.line_id and part = s.part and not made) v
    cross join lateral (
      select coalesce(sum(delta_micro), 0) as micro, count(*) as rows from stock.recost
      where line_id = s.line_id and part = s.part) r
    where s.branch_id = ${ctx.branch} and s.menu_item_id is not null
      and s.business_day between ${period.from} and ${period.to}
    group by s.menu_item_id`.execute(ctx.tx)
  const items = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  const sold = result.rows.flatMap((r) => {
    const item = items.get(r.menuItemId)
    const qty = Number(r.qty)
    if (!item || qty <= 0) return []
    // Portions, or kilograms for dishes sold by weight.
    const per = item.soldBy === 'weight' ? 1_000_000 : 1_000
    const costFils = Number(roundDiv(BigInt(r.cost) * BigInt(per), BigInt(qty)))
    const netPriceFils = withoutVat(item.priceFils)
    return [
      {
        menuItemId: item.id,
        name: item.name,
        nameAr: item.nameAr,
        sold: qty / per,
        marginFils: netPriceFils - costFils,
        totalMarginFils: Math.round(((netPriceFils - costFils) * qty) / per),
        costFils,
        netPriceFils,
        incomplete: r.incomplete,
        hasRecipe: r.hasRecipe,
      },
    ]
  })
  const costed = sold.filter((s) => s.hasRecipe)
  const groups = menuGroups(costed.map((s) => ({ id: s.menuItemId, sold: s.sold, marginFils: s.marginFils })))
  return {
    rows: costed
      .map(({ hasRecipe: _, ...s }) => ({ ...s, group: groups.get(s.menuItemId) ?? 'weak' }))
      .sort((a, b) => b.totalMarginFils - a.totalMarginFils),
    totalMarginFils: costed.reduce((s, r) => s + r.totalMarginFils, 0),
    withoutRecipe: sold.length - costed.length,
  }
}
