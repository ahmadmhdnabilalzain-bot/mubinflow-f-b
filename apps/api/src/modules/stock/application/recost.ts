/**
 * A bill entered late: dishes sold since its date were costed without it. Their cost is worked out again and the
 * difference kept beside the sale. The books follow from the nightly stock value.
 */
import { costOf } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { loadBook } from './book.ts'
import { today } from './movements.ts'

export async function recostSales(
  ctx: Ctx,
  billId: string,
  date: string,
  ingredientIds: readonly string[],
): Promise<void> {
  if (ingredientIds.length === 0 || date >= (await today(ctx))) return
  // An old bill found after a newer one says nothing about what things cost since.
  const newer = await ctx.tx
    .selectFrom('stock.price')
    .select('ingredientId')
    .where('ingredientId', 'in', [...ingredientIds])
    .where('date', '>', date)
    .execute()
  const known = new Set(newer.map((p) => p.ingredientId))
  const book = await loadBook(ctx)
  for (const ingredientId of new Set(ingredientIds)) {
    const { cost, missing } = book.unit(ingredientId)
    if (known.has(ingredientId) || missing.length > 0) continue
    const { rows } = await sql<{
      lineId: string
      part: number
      gross: string
      booked: string
      prior: string
      sold: number
      voided: string
    }>`
      select s.line_id, s.part, sum(-m.qty) as gross, sum(-m.value_micro) as booked, s.qty as sold,
             coalesce((select sum(r.delta_micro) from stock.recost r
               where r.line_id = s.line_id and r.part = s.part and r.ingredient_id = ${ingredientId}), 0) as prior,
             coalesce((select sum(v.qty) from stock.sale_void v
               where v.line_id = s.line_id and v.part = s.part and not v.made), 0) as voided
      from stock.sale_line s
      join stock.movement m on m.source_id = s.line_id and m.kind = 'sale' and m.ingredient_id = ${ingredientId}
        and m.line_key = case when s.part = 0 then '' else 'part ' || s.part end
      where s.branch_id = ${ctx.branch} and s.business_day >= ${date}::date
      group by s.line_id, s.part, s.qty`.execute(ctx.tx)
    for (const row of rows) {
      const kept = row.sold > 0 ? Math.max(0, row.sold - Number(row.voided)) / row.sold : 0
      const delta = Math.round(
        (costOf(Number(row.gross), cost) - Number(row.booked)) * kept - Number(row.prior),
      )
      if (delta === 0) continue
      await ctx.tx
        .insertInto('stock.recost')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: ctx.branch,
          lineId: row.lineId,
          part: row.part,
          ingredientId,
          billId,
          deltaMicro: delta,
        })
        .onConflict((c) => c.columns(['lineId', 'part', 'ingredientId', 'billId']).doNothing())
        .execute()
    }
  }
}
