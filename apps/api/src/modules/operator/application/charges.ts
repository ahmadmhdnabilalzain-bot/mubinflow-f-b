import type { Charge } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

export async function listCharges(ctx: Ctx): Promise<Charge[]> {
  const rows = await ctx.tx.selectFrom('operator.charge').selectAll().orderBy('periodStart', 'desc').execute()
  return rows.map((r) => ({
    id: r.id,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    issuedOn: r.issuedOn,
    dueOn: r.dueOn,
    netFils: r.netFils,
    vatFils: r.vatFils,
    totalFils: r.totalFils,
    invoiceNumber: r.invoiceNumber,
    paidOn: r.paidOn,
    cancelled: r.cancelledAt !== null,
  }))
}
