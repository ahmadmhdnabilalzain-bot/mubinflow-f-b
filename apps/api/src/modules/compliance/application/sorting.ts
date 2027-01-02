import {
  type SortedWaste,
  type SortedWasteInput,
  WASTE_FRACTIONS,
  type WasteFraction,
} from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { today } from './shared.ts'

export async function addSortedWaste(ctx: Ctx, input: z.output<typeof SortedWasteInput>) {
  if (input.weighedOn > today(ctx)) throw invalid('date_ahead', 'This day has not come yet')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('compliance.sortedWaste')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      weighedOn: input.weighedOn,
      fraction: input.fraction,
      qtyMilli: input.qtyMilli,
      collector: input.collector || null,
      note: input.note || null,
      recordedByName: ctx.actor.name,
      recordedAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.live('compliance')
  return { id }
}

export async function sortedWaste(ctx: Ctx, period: { from: string; to: string }): Promise<SortedWaste> {
  const rows = await ctx.tx
    .selectFrom('compliance.sortedWaste')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('weighedOn', '>=', period.from)
    .where('weighedOn', '<=', period.to)
    .orderBy('weighedOn', 'desc')
    .orderBy('id', 'desc')
    .execute()
  const entries = rows.map((r) => ({
    id: r.id,
    weighedOn: r.weighedOn,
    fraction: r.fraction as WasteFraction,
    qtyMilli: Number(r.qtyMilli),
    collector: r.collector,
    note: r.note,
    recordedByName: r.recordedByName,
  }))
  const totals = WASTE_FRACTIONS.map((fraction) => ({
    fraction,
    qtyMilli: entries.filter((e) => e.fraction === fraction).reduce((sum, e) => sum + e.qtyMilli, 0),
  })).filter((row) => row.qtyMilli !== 0)
  return { entries, totals }
}
