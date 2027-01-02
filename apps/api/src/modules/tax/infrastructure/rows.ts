import type {
  Buyer,
  CreditNoteDocument,
  InvoiceDocument,
  InvoiceLine,
  InvoiceTotals,
} from '@mubinflow/contracts'
import type { FeeProfile, VatBreakdown } from '@mubinflow/core'
import type { Selectable } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import type { DB } from '../../../platform/db-types.ts'
import { notFound } from '../../../platform/errors.ts'

/** Who sold, as it was on the day. */
export interface Seller {
  name: string
  legalName: string
  legalNameAr: string | null
  trn: string | null
  tradeLicenceNo: string | null
  /** Absent for the company itself, which is every document written before there were several. */
  entityId?: string
  branchName: string
  branchNameAr: string | null
  address: string | null
  addressAr: string | null
  emirate: string
  phone: string | null
}

export type InvoiceRow = Selectable<DB['tax.invoice']>
export type CreditNoteRow = Selectable<DB['tax.creditNote']>

export const totalsOf = (row: InvoiceRow | CreditNoteRow): InvoiceTotals => ({
  netFils: row.netFils,
  discountFils: row.discountFils,
  serviceChargeFils: row.serviceChargeFils,
  municipalityFeeFils: row.municipalityFeeFils,
  vatFils: row.vatFils,
  roundingFils: row.roundingFils,
  totalFils: row.totalFils,
})

const lineOf = (row: Selectable<DB['tax.invoiceLine']>): InvoiceLine => ({
  lineId: row.lineId,
  menuItemId: row.menuItemId,
  name: row.name,
  nameAr: row.nameAr,
  type: row.type as InvoiceLine['type'],
  qty: row.qty,
  soldBy: row.soldBy as InvoiceLine['soldBy'],
  unitPriceFils: row.unitPriceFils,
  options: row.options as InvoiceLine['options'],
  grossFils: row.grossFils,
  discountFils: row.discountFils,
  amountFils: row.amountFils,
  netFils: row.netFils,
  vatFils: row.vatFils,
  vatCategory: row.vatCategory as InvoiceLine['vatCategory'],
  chargeable: row.chargeable,
})

export interface StoredInvoice {
  document: InvoiceDocument
  seller: Seller
  vatBreakdown: VatBreakdown[]
  supplyDate: string
  replacesInvoiceId: string | null
  /** Invoice line row id by the sale's lineId. */
  lineIds: Map<string, string>
}

export async function loadInvoice(ctx: Ctx, id: string): Promise<StoredInvoice> {
  const row = await ctx.tx.selectFrom('tax.invoice').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw notFound('Invoice')
  const lines = await ctx.tx
    .selectFrom('tax.invoiceLine')
    .selectAll()
    .where('invoiceId', '=', id)
    .orderBy('position')
    .execute()
  return {
    seller: row.seller as Seller,
    vatBreakdown: row.vatBreakdown as VatBreakdown[],
    supplyDate: row.supplyDate ?? row.businessDay,
    replacesInvoiceId: row.replacesInvoiceId,
    lineIds: new Map(lines.map((l) => [l.lineId, l.id])),
    document: {
      id: row.id,
      number: row.number,
      kind: row.kind as InvoiceDocument['kind'],
      branchId: row.branchId,
      businessDay: row.businessDay,
      issuedAt: row.issuedAt,
      checkId: row.checkId,
      orderId: row.orderId,
      orderNumber: row.orderNumber,
      channel: row.channel as InvoiceDocument['channel'],
      guestId: row.guestId,
      staffId: row.staffId,
      tableName: row.tableName,
      covers: row.covers,
      buyer: row.buyer as Buyer | null,
      feeProfile: row.feeProfile as FeeProfile,
      payments: row.payments as InvoiceDocument['payments'],
      lines: lines.map(lineOf),
      totals: totalsOf(row),
      replacesInvoiceId: row.replacesInvoiceId,
      ...(row.advance ? { advance: true } : {}),
    },
  }
}

/** Credit notes of one invoice, oldest first, with their lines mapped back to the invoice's lines. */
export async function loadCreditNotes(
  ctx: Ctx,
  invoiceId: string,
): Promise<{ row: CreditNoteRow; lines: InvoiceLine[] }[]> {
  const notes = await ctx.tx
    .selectFrom('tax.creditNote')
    .selectAll()
    .where('invoiceId', '=', invoiceId)
    .orderBy('issuedAt')
    .orderBy('number')
    .execute()
  if (notes.length === 0) return []
  const lines = await ctx.tx
    .selectFrom('tax.creditNoteLine as c')
    .innerJoin('tax.invoiceLine as i', 'i.id', 'c.invoiceLineId')
    .select([
      'c.creditNoteId',
      'c.qty',
      'c.grossFils',
      'c.discountFils',
      'c.amountFils',
      'c.netFils',
      'c.vatFils',
      'i.lineId',
      'i.menuItemId',
      'i.name',
      'i.nameAr',
      'i.type',
      'i.soldBy',
      'i.unitPriceFils',
      'i.options',
      'i.vatCategory',
      'i.chargeable',
    ])
    .where(
      'c.creditNoteId',
      'in',
      notes.map((n) => n.id),
    )
    .orderBy('c.position')
    .execute()
  return notes.map((row) => ({
    row,
    lines: lines
      .filter((l) => l.creditNoteId === row.id)
      .map(({ creditNoteId: _, ...l }) => l as InvoiceLine),
  }))
}

export function creditNoteDocument(
  row: CreditNoteRow,
  lines: InvoiceLine[],
  invoice: InvoiceDocument,
): CreditNoteDocument {
  return {
    id: row.id,
    number: row.number,
    invoiceId: invoice.id,
    invoiceNumber: invoice.number,
    branchId: row.branchId,
    businessDay: row.businessDay,
    issuedAt: row.issuedAt,
    orderId: invoice.orderId,
    guestId: invoice.guestId,
    channel: invoice.channel,
    reason: row.reason,
    lines,
    totals: totalsOf(row),
    ...(invoice.advance ? { advance: true } : {}),
  }
}
