import type { CreditNoteDocument, InvoiceDocument } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { creditNoteDocument, loadCreditNotes, loadInvoice } from '../infrastructure/rows.ts'

export interface DocumentFilter {
  /** Row ids of invoices or credit notes, or of their lines, as sync.rows_arrived names them. */
  invoiceIds?: string[]
  invoiceLineIds?: string[]
  creditNoteIds?: string[]
  creditNoteLineIds?: string[]
  /** Or everything of these trading days. */
  days?: { from: string; to: string }
}

export interface TaxDocuments {
  invoices: InvoiceDocument[]
  creditNotes: { note: CreditNoteDocument; staffId: string | null }[]
}

/** The documents as they were announced, for modules that keep figures worked out from them. */
export async function documentsFor(ctx: Ctx, filter: DocumentFilter): Promise<TaxDocuments> {
  const invoiceIds = new Set(filter.invoiceIds ?? [])
  const noteIds = new Set(filter.creditNoteIds ?? [])
  if (filter.invoiceLineIds?.length) {
    const rows = await ctx.tx
      .selectFrom('tax.invoiceLine')
      .select('invoiceId')
      .where('id', 'in', filter.invoiceLineIds)
      .execute()
    for (const row of rows) invoiceIds.add(row.invoiceId)
  }
  if (filter.creditNoteLineIds?.length) {
    const rows = await ctx.tx
      .selectFrom('tax.creditNoteLine')
      .select('creditNoteId')
      .where('id', 'in', filter.creditNoteLineIds)
      .execute()
    for (const row of rows) noteIds.add(row.creditNoteId)
  }
  if (filter.days) {
    const { from, to } = filter.days
    const invoices = await ctx.tx
      .selectFrom('tax.invoice')
      .select('id')
      .where('businessDay', '>=', from)
      .where('businessDay', '<=', to)
      .execute()
    for (const row of invoices) invoiceIds.add(row.id)
    const notes = await ctx.tx
      .selectFrom('tax.creditNote')
      .select('id')
      .where('businessDay', '>=', from)
      .where('businessDay', '<=', to)
      .execute()
    for (const row of notes) noteIds.add(row.id)
  }

  const invoices: InvoiceDocument[] = []
  for (const id of [...invoiceIds].sort()) {
    // A line can arrive before its invoice while a venue sends its first copy.
    const exists = await ctx.tx.selectFrom('tax.invoice').select('id').where('id', '=', id).executeTakeFirst()
    if (exists) invoices.push((await loadInvoice(ctx, id)).document)
  }
  const creditNotes: TaxDocuments['creditNotes'] = []
  const noteRows = noteIds.size
    ? await ctx.tx
        .selectFrom('tax.creditNote')
        .select(['id', 'invoiceId', 'staffId'])
        .where('id', 'in', [...noteIds])
        .execute()
    : []
  for (const { id, invoiceId, staffId } of noteRows) {
    const { document } = await loadInvoice(ctx, invoiceId)
    const found = (await loadCreditNotes(ctx, invoiceId)).find((n) => n.row.id === id)
    if (found) creditNotes.push({ note: creditNoteDocument(found.row, found.lines, document), staffId })
  }
  return { invoices, creditNotes }
}
