import type { Buyer, InvoiceDocument } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, notFound } from '../../../platform/errors.ts'
import { loadCreditNotes, loadInvoice, type Seller } from '../infrastructure/rows.ts'
import { issueCreditNote } from './credit-note.ts'
import { writeInvoice } from './issue-invoice.ts'

/**
 * Wrong or missing buyer details. An invoice is never edited, so it is credited in full and issued again
 * for the same sale, in one step. Money does not move.
 */
export async function reissueInvoice(ctx: Ctx, invoiceId: string, buyer: Buyer): Promise<InvoiceDocument> {
  await ctx.lock(`tax.invoice:${invoiceId}`)
  const { document, supplyDate } = await loadInvoice(ctx, invoiceId)
  if (document.branchId !== ctx.branch) throw notFound('Invoice')
  if ((await loadCreditNotes(ctx, invoiceId)).length > 0) {
    throw conflict('already_credited', 'This invoice has refunds, so it cannot be issued again')
  }
  const { seller } = await ctx.tx
    .selectFrom('tax.invoice')
    .select('seller')
    .where('id', '=', invoiceId)
    .executeTakeFirstOrThrow()
  await issueCreditNote(ctx, { invoiceId, reason: 'Buyer details corrected' })
  const {
    id: _i,
    number: _n,
    kind: _k,
    branchId: _b,
    businessDay: _d,
    issuedAt: _a,
    totals,
    lines,
    ...sale
  } = document
  return writeInvoice(
    ctx,
    {
      ...sale,
      buyer,
      lines: lines.map(({ netFils: _net, vatFils: _vat, ...line }) => line),
      roundingFils: totals.roundingFils,
    },
    { invoiceId, supplyDate, entityId: (seller as Seller).entityId ?? null },
  )
}
