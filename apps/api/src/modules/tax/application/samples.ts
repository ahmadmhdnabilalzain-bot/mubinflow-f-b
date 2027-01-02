import type { Ctx } from '../../../platform/context.ts'

const SAMPLES = 10

/** The latest tax invoices of the branch, to hand one across the counter to whoever asks to see one. */
export async function latestInvoices(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('tax.invoice')
    .select(['id', 'number', 'issuedAt', 'totalFils'])
    .where('branchId', '=', ctx.branch)
    .orderBy('issuedAt', 'desc')
    .orderBy('id', 'desc')
    .limit(SAMPLES)
    .execute()
  return rows.map((r) => ({ ...r, issuedAt: new Date(r.issuedAt).toISOString() }))
}
