/** What a manager is asked about, read from this module's own records. */
import { taxApi } from '@mubinflow/contracts'
import { roundDiv } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { describeApproval } from '../../identity/index.ts'

/** A document's number and what it comes to; with lines chosen, what those come to. */
export async function invoiceStake(
  ctx: Ctx,
  invoiceId: string,
  lines?: readonly { lineId: string; qty?: number | null | undefined }[] | null,
): Promise<{ name: string; amountFils: number } | null> {
  const invoice = await ctx.tx
    .selectFrom('tax.invoice')
    .select(['number', 'totalFils'])
    .where('id', '=', invoiceId)
    .executeTakeFirst()
  if (!invoice) return null
  if (!lines?.length) return { name: invoice.number, amountFils: invoice.totalFils }
  const rows = await ctx.tx
    .selectFrom('tax.invoiceLine')
    .select(['id', 'lineId', 'qty', 'amountFils'])
    .where('invoiceId', '=', invoiceId)
    .execute()
  const amountFils = lines.reduce((sum, chosen) => {
    const row = rows.find((r) => r.id === chosen.lineId || r.lineId === chosen.lineId)
    if (!row) return sum
    const part = chosen.qty && chosen.qty < row.qty ? chosen.qty : row.qty
    return sum + Number(roundDiv(BigInt(row.amountFils) * BigInt(part), BigInt(row.qty)))
  }, 0)
  return { name: invoice.number, amountFils }
}

export async function creditNoteStake(ctx: Ctx, id: string) {
  const note = await ctx.tx
    .selectFrom('tax.creditNote')
    .select(['number', 'totalFils'])
    .where('id', '=', id)
    .executeTakeFirst()
  return note ? { name: note.number, amountFils: note.totalFils } : null
}

export function describeTaxApprovals(): void {
  describeApproval(taxApi.createCreditNote, (ctx, { body }) => invoiceStake(ctx, body.invoiceId, body.lines))
  describeApproval(taxApi.reissueInvoice, async (ctx, { params, body }) => {
    const invoice = await invoiceStake(ctx, params.id)
    const buyer = body.buyer?.name
    return invoice && { ...invoice, name: [invoice.name, buyer].filter(Boolean).join(' → ') }
  })
}
