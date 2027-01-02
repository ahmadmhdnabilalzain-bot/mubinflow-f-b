import type { Ctx } from '../../../platform/context.ts'

/** What the branch sold on each business day, in fils with VAT, after credit notes. */
export async function salesByDay(ctx: Ctx, from: string, to: string): Promise<Map<string, number>> {
  const days = new Map<string, number>()
  for (const [table, sign] of [
    ['tax.invoice', 1],
    ['tax.creditNote', -1],
  ] as const) {
    const rows = await ctx.tx
      .selectFrom(table)
      .select((eb) => ['businessDay', eb.fn.sum<string>('totalFils').as('fils')])
      .where('branchId', '=', ctx.branch)
      .where('businessDay', '>=', from)
      .where('businessDay', '<=', to)
      .groupBy('businessDay')
      .execute()
    for (const row of rows)
      days.set(row.businessDay, (days.get(row.businessDay) ?? 0) + sign * Number(row.fils))
  }
  return days
}
