import { type CreditNoteDocument, CreditNoteInput } from '@mubinflow/contracts'
import { businessDay, type VatBreakdown } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { CreditError, type Credited, planCredit } from '../domain/credit.ts'
import {
  creditNoteDocument,
  loadCreditNotes,
  loadInvoice,
  type Seller,
  totalsOf,
} from '../infrastructure/rows.ts'
import { nextDocumentNumber } from './number-series.ts'

const SENTENCES = {
  nothing_left: 'Everything on this invoice has already been refunded',
  too_much: 'More than is left on the invoice',
  unknown_line: 'This line is not on the invoice',
} as const

/**
 * Reverses all or part of an invoice. The branch of the request must be the invoice's branch.
 * The money going back is the payments module's work: this is the legal document.
 */
export async function issueCreditNote(
  ctx: Ctx,
  input: z.input<typeof CreditNoteInput>,
  /** Only whoever holds the money of an advance invoice may take that invoice back. */
  options: { advance?: boolean } = {},
): Promise<CreditNoteDocument> {
  const { invoiceId, reason, lines: wanted } = CreditNoteInput.parse(input)
  // Invoices cannot be locked as rows (they are never updated), so two refunds queue on the name.
  await ctx.lock(`tax.invoice:${invoiceId}`)
  const invoice = await loadInvoice(ctx, invoiceId)
  const { document } = invoice
  if (document.branchId !== ctx.branch) throw notFound('Invoice')
  if (document.advance && !options.advance) {
    throw conflict('advance_invoice', 'This invoice is for a deposit: give back or use the deposit instead')
  }

  const notes = await loadCreditNotes(ctx, invoiceId)
  const credited = new Map<string, Credited>()
  for (const line of notes.flatMap((n) => n.lines)) {
    const sum = credited.get(line.lineId)
    credited.set(line.lineId, {
      qty: (sum?.qty ?? 0) + line.qty,
      grossFils: (sum?.grossFils ?? 0) + line.grossFils,
      discountFils: (sum?.discountFils ?? 0) + line.discountFils,
      amountFils: (sum?.amountFils ?? 0) + line.amountFils,
      netFils: (sum?.netFils ?? 0) + line.netFils,
      vatFils: (sum?.vatFils ?? 0) + line.vatFils,
    })
  }

  let plan: ReturnType<typeof planCredit>
  try {
    plan = planCredit({
      invoiceLines: document.lines,
      invoiceTotals: document.totals,
      invoiceVat: invoice.vatBreakdown,
      profile: document.feeProfile,
      credited,
      previous: notes.map((n) => ({
        totals: totalsOf(n.row),
        vatBreakdown: n.row.vatBreakdown as VatBreakdown[],
      })),
      wanted: wanted ?? null,
    })
  } catch (error) {
    if (!(error instanceof CreditError)) throw error
    if (error.code === 'unknown_line') throw invalid(error.code, SENTENCES[error.code])
    throw conflict(error.code, SENTENCES[error.code])
  }

  const branch = await getBranch(ctx, ctx.branch)
  const id = ctx.newId()
  const row = await ctx.tx
    .insertInto('tax.creditNote')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      number: await nextDocumentNumber(ctx, 'credit_note', {
        id: (invoice.seller as Seller).entityId ?? ctx.companyId,
      }),
      invoiceId,
      businessDay: businessDay(ctx.now, branch.closingHour),
      issuedAt: ctx.now.toISOString(),
      reason,
      staffId: ctx.actor.kind === 'user' ? ctx.actor.id : null,
      vatBreakdown: json(plan.vatBreakdown),
      ...plan.totals,
    })
    .returningAll()
    .executeTakeFirstOrThrow()
  await ctx.tx
    .insertInto('tax.creditNoteLine')
    .values(
      plan.lines.map((line, position) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        creditNoteId: id,
        invoiceLineId: invoice.lineIds.get(line.lineId) as string,
        position,
        qty: line.qty,
        grossFils: line.grossFils,
        discountFils: line.discountFils,
        amountFils: line.amountFils,
        netFils: line.netFils,
        vatFils: line.vatFils,
      })),
    )
    .execute()
  const note = { ...creditNoteDocument(row, plan.lines, document), issuedByName: ctx.actor.name }
  await ctx.emit('tax.credit_note_issued', note)
  await ctx.audit('tax.credit_note_issued', {
    entity: 'invoice',
    entityId: invoiceId,
    details: { number: note.number, invoice: document.number, totalFils: note.totals.totalFils, reason },
  })
  await ctx.live('tax', { id: invoiceId })
  return note
}
