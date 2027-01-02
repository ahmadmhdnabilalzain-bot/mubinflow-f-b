import type { Buyer, InvoiceDetail, InvoiceSummary, ReceiptDocument } from '@mubinflow/contracts'
import { addDays, businessDay, type VatBreakdown } from '@mubinflow/core'
import { VAT_RETURN } from '@mubinflow/uae-rules'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import {
  creditNoteDocument,
  loadCreditNotes,
  loadInvoice,
  type Seller,
  totalsOf,
} from '../infrastructure/rows.ts'

export async function listInvoices(
  ctx: Ctx,
  query: {
    limit: number
    cursor?: string | undefined
    from?: string | undefined
    to?: string | undefined
    search?: string | undefined
    show: 'all' | 'company' | 'refunded'
  },
): Promise<{ items: InvoiceSummary[]; nextCursor: string | null; count: number; salesFils: number }> {
  const credited = sql<number>`coalesce((select sum(c.total_fils) from tax.credit_note c where c.invoice_id = i.id), 0)::bigint`
  let found = ctx.tx.selectFrom('tax.invoice as i').where('i.branchId', '=', ctx.branch)
  if (query.from) found = found.where('i.businessDay', '>=', query.from)
  if (query.to) found = found.where('i.businessDay', '<=', query.to)
  if (query.show === 'company') found = found.where('i.buyer', 'is not', null)
  if (query.show === 'refunded') found = found.where(sql<boolean>`${credited} > 0`)
  if (query.search) {
    const like = `%${query.search.replace(/[\\%_]/g, '\\$&')}%`
    found = found.where(
      sql<boolean>`(i.number ilike ${like} or i.buyer ->> 'name' ilike ${like} or i.table_name ilike ${like}
        or i.order_number ilike ${like} or to_char(i.total_fils / 100.0, 'FM999999990.00') = ${query.search})`,
    )
  }
  const figures = await found
    .select([
      sql<number>`count(*)::int`.as('count'),
      sql<number>`coalesce(sum(i.total_fils - ${credited}), 0)::bigint`.as('salesFils'),
    ])
    .executeTakeFirstOrThrow()
  let page = found
    .leftJoin('tax.einvoice as e', (join) =>
      join.onRef('e.documentId', '=', 'i.id').on('e.documentType', '=', 'invoice'),
    )
    .select([
      'i.id',
      'i.number',
      'i.kind',
      'i.issuedAt',
      'i.businessDay',
      'i.channel',
      'i.tableName',
      'i.orderNumber',
      sql<string | null>`i.buyer ->> 'name'`.as('buyerName'),
      'i.netFils',
      'i.serviceChargeFils',
      'i.municipalityFeeFils',
      'i.roundingFils',
      'i.vatFils',
      'i.totalFils',
      credited.as('creditedFils'),
      'e.state as einvoice',
    ])
    .orderBy('i.number', 'desc')
    .limit(query.limit + 1)
  if (query.cursor) page = page.where('i.number', '<', query.cursor)
  const rows = await page.execute()
  const items = rows.slice(0, query.limit) as InvoiceSummary[]
  return {
    items,
    nextCursor: rows.length > query.limit ? (items.at(-1)?.number ?? null) : null,
    ...figures,
  }
}

async function ownInvoice(ctx: Ctx, id: string) {
  const stored = await loadInvoice(ctx, id)
  if (stored.document.branchId !== ctx.branch) throw notFound('Invoice')
  return stored
}

export async function getInvoice(ctx: Ctx, id: string): Promise<InvoiceDetail> {
  const { document, supplyDate } = await ownInvoice(ctx, id)
  const notes = await loadCreditNotes(ctx, id)
  const left = Object.fromEntries(document.lines.map((l) => [l.lineId, l.qty]))
  for (const line of notes.flatMap((n) => n.lines)) left[line.lineId] = (left[line.lineId] ?? 0) - line.qty
  const einvoice = await ctx.tx
    .selectFrom('tax.einvoice')
    .select('state')
    .where('documentType', '=', 'invoice')
    .where('documentId', '=', id)
    .executeTakeFirst()
  const replacedBy = await ctx.tx
    .selectFrom('tax.invoice')
    .select('number')
    .where('replacesInvoiceId', '=', id)
    .executeTakeFirst()
  const branch = await getBranch(ctx)
  return {
    invoice: document,
    creditNotes: notes.map((n) => creditNoteDocument(n.row, n.lines, document)),
    left,
    einvoice: einvoice?.state ?? null,
    replacedByNumber: replacedBy?.number ?? null,
    late: businessDay(ctx.now, branch.closingHour) > addDays(supplyDate, VAT_RETURN.invoiceWithinDays),
  }
}

const isPrinted = async (ctx: Ctx, documentId: string) =>
  !!(await ctx.tx
    .selectFrom('tax.printLog')
    .select('id')
    .where('documentId', '=', documentId)
    .limit(1)
    .executeTakeFirst())

const sellerOf = ({ name: _, ...seller }: Seller): ReceiptDocument['seller'] => seller

const payments = (list: { method: string; amountFils: number; tipFils: number }[]) =>
  list.map(({ method, amountFils, tipFils }) => ({
    method: method as ReceiptDocument['payments'][number]['method'],
    amountFils,
    tipFils,
  }))

/** The invoice as printed. The printer package draws receipts from this shape. */
export async function receiptDocument(ctx: Ctx, invoiceId: string): Promise<ReceiptDocument> {
  const { document, seller, vatBreakdown, supplyDate, replacesInvoiceId } = await ownInvoice(ctx, invoiceId)
  const replaced = replacesInvoiceId
    ? await ctx.tx
        .selectFrom('tax.invoice')
        .select('number')
        .where('id', '=', replacesInvoiceId)
        .executeTakeFirst()
    : null
  return {
    type: 'invoice',
    id: document.id,
    number: document.number,
    kind: document.kind,
    issuedAt: document.issuedAt,
    businessDay: document.businessDay,
    supplyDate,
    copy: await isPrinted(ctx, document.id),
    seller: sellerOf(seller),
    buyer: document.buyer,
    orderNumber: document.orderNumber,
    tableName: document.tableName,
    lines: document.lines,
    totals: document.totals,
    vatBreakdown,
    serviceChargeBp: document.feeProfile.serviceChargeBp,
    municipalityFeeBp: document.feeProfile.municipalityFeeBp,
    vatBp: document.feeProfile.vatBp,
    priceBasis: document.feeProfile.priceBasis,
    payments: payments(document.payments),
    credit: null,
    replacesNumber: replaced?.number ?? null,
  }
}

export async function creditNoteReceipt(ctx: Ctx, creditNoteId: string): Promise<ReceiptDocument> {
  const found = await ctx.tx
    .selectFrom('tax.creditNote')
    .select('invoiceId')
    .where('id', '=', creditNoteId)
    .executeTakeFirst()
  if (!found) throw notFound('Credit note')
  const invoice = await receiptDocument(ctx, found.invoiceId)
  const notes = await loadCreditNotes(ctx, found.invoiceId)
  const index = notes.findIndex((n) => n.row.id === creditNoteId)
  const note = notes[index]
  if (!note) throw notFound('Credit note')
  // A second note starts from the value left by the first.
  const before = notes.slice(0, index).reduce((s, n) => s - n.row.totalFils, invoice.totals.totalFils)
  return {
    ...invoice,
    type: 'credit_note',
    id: note.row.id,
    number: note.row.number,
    issuedAt: note.row.issuedAt,
    businessDay: note.row.businessDay,
    copy: await isPrinted(ctx, note.row.id),
    buyer: invoice.buyer as Buyer | null,
    lines: note.lines,
    totals: totalsOf(note.row),
    vatBreakdown: note.row.vatBreakdown as VatBreakdown[],
    payments: [],
    replacesNumber: null,
    credit: {
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
      invoiceIssuedAt: invoice.issuedAt,
      originalTotalFils: before,
      correctedTotalFils: before - note.row.totalFils,
      reason: note.row.reason,
    },
  }
}

/** Remembers that a document was printed, so the next print says "Copy". */
export async function markPrinted(ctx: Ctx, documentId: string): Promise<void> {
  const found = await ctx.tx
    .selectFrom('tax.invoice')
    .select('id')
    .where('id', '=', documentId)
    .where('branchId', '=', ctx.branch)
    .union(
      ctx.tx
        .selectFrom('tax.creditNote')
        .select('id')
        .where('id', '=', documentId)
        .where('branchId', '=', ctx.branch),
    )
    .executeTakeFirst()
  if (!found) throw notFound('Document')
  await ctx.tx
    .insertInto('tax.printLog')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      documentId,
      printedAt: ctx.now.toISOString(),
      staffId: ctx.actor.kind === 'user' ? ctx.actor.id : null,
    })
    .execute()
}

/** What was given back on these invoices, credit note by credit note, oldest first. */
export async function refundsOfInvoices(ctx: Ctx, invoiceIds: readonly string[]) {
  if (invoiceIds.length === 0) return []
  const rows = await ctx.tx
    .selectFrom('tax.creditNote')
    .select(['invoiceId', 'number', 'issuedAt', 'totalFils'])
    .where('invoiceId', 'in', invoiceIds)
    .orderBy('issuedAt')
    .orderBy('number')
    .execute()
  return rows.map((r) => ({
    invoiceId: r.invoiceId,
    number: r.number,
    issuedAt: new Date(r.issuedAt).toISOString(),
    totalFils: Number(r.totalFils),
  }))
}
