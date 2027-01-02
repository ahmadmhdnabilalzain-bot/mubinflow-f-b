import type { Ctx } from '../../../platform/context.ts'

/** When each branch last sold something, for whoever watches that a venue is alive. */
export async function lastSales(ctx: Ctx): Promise<{ branchId: string; at: string }[]> {
  return ctx.tx
    .selectFrom('tax.invoice')
    .select(['branchId', (eb) => eb.fn.max('issuedAt').as('at')])
    .groupBy('branchId')
    .execute()
}
