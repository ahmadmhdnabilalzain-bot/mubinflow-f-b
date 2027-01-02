import { type InvoiceDocument, Sale, type SaleInput } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { needsBuyerAddress } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid } from '../../../platform/errors.ts'
import { entityAt, getBranch, getCompany, listLegalEntities } from '../../identity/index.ts'
import { withoutVat } from '../domain/staff-meal.ts'
import { taxDocument } from '../domain/totals.ts'
import { loadInvoice, type Seller } from '../infrastructure/rows.ts'
import { taxChoices } from './choices.ts'
import { nextDocumentNumber } from './number-series.ts'
import { stored } from './scope.ts'

/**
 * Turns a settled check into its legal document, in the same transaction that closes the check.
 * Payments must cover the total exactly: change is given before, tips are kept apart.
 */
export async function issueInvoice(
  ctx: Ctx,
  input: SaleInput,
  /** The credited invoice of the same sale that this one takes the place of. */
  replacesInvoiceId?: string,
): Promise<InvoiceDocument> {
  if (!replacesInvoiceId) return writeInvoice(ctx, await asChosen(ctx, input), null)
  const { supplyDate, seller } = await loadInvoice(ctx, replacesInvoiceId)
  const entityId = (seller as Seller).entityId ?? null
  return writeInvoice(ctx, input, { invoiceId: replacesInvoiceId, supplyDate, entityId })
}

/** A bill paid wholly as a staff meal carries no VAT where the business chose so. */
async function asChosen(ctx: Ctx, input: SaleInput): Promise<SaleInput> {
  const sale = Sale.parse(input)
  const staffMeal = sale.payments.length > 0 && sale.payments.every((p) => p.method === 'staff_meal')
  return staffMeal && (await taxChoices(ctx)).staffMealVat === 'none' ? withoutVat(sale) : sale
}

/** The tax invoice for money taken in advance. The caller credits it again when the money is used. */
export const issueAdvanceInvoice = (ctx: Ctx, input: SaleInput): Promise<InvoiceDocument> =>
  writeInvoice(ctx, input, null, true)

/** replaces: the invoice this one corrects, which has just been credited in full. */
export async function writeInvoice(
  ctx: Ctx,
  input: SaleInput,
  replaces: { invoiceId: string; supplyDate: string; entityId: string | null } | null,
  advance = false,
): Promise<InvoiceDocument> {
  const sale = Sale.parse(input)
  const [branch, company] = [await getBranch(ctx, ctx.branch), await getCompany(ctx)]
  const { lines, totals, vatBreakdown } = taxDocument(sale.lines, sale.feeProfile, sale.roundingFils)
  const paid = sale.payments.reduce((s, p) => s + p.amountFils, 0)
  if (paid !== totals.totalFils) {
    throw invalid('payment_mismatch', `Paid ${paid} fils for a bill of ${totals.totalFils} fils`)
  }
  if (needsBuyerAddress(sale.buyer, totals.totalFils)) {
    throw invalid('buyer_address_needed', 'An invoice over AED 10,000 needs the buyer address')
  }
  const today = businessDay(ctx.now, branch.closingHour)
  const { lines: _lines, roundingFils: _rounding, ...about } = sale
  // A correction stays with the company that wrote the original, wherever the branch belongs by now.
  const entity = replaces
    ? ((await listLegalEntities(ctx)).find((e) => e.id === (replaces.entityId ?? ctx.companyId)) ??
      (await entityAt(ctx, branch.id, today)))
    : await entityAt(ctx, branch.id, today)
  const own = stored(ctx, entity)
  const document: InvoiceDocument = {
    ...about,
    id: ctx.newId(),
    number: await nextDocumentNumber(ctx, 'invoice', entity),
    kind: !entity.trn ? 'receipt' : sale.buyer ? 'full' : 'simplified',
    branchId: branch.id,
    businessDay: today,
    issuedAt: ctx.now.toISOString(),
    lines,
    totals,
    replacesInvoiceId: replaces?.invoiceId ?? null,
    ...(advance ? { advance: true } : {}),
  }
  const seller: Seller = {
    name: company.name,
    legalName: entity.name,
    legalNameAr: entity.nameAr,
    trn: entity.trn,
    tradeLicenceNo: branch.tradeLicenceNo ?? entity.tradeLicenceNo,
    ...(own ? { entityId: own } : {}),
    branchName: branch.name,
    branchNameAr: branch.nameAr,
    address: branch.address,
    addressAr: branch.addressAr,
    emirate: branch.emirate,
    phone: branch.phone,
  }
  const { lines: documentLines, totals: t, buyer, feeProfile, payments, ...columns } = document
  await ctx.tx
    .insertInto('tax.invoice')
    .values({
      ...columns,
      ...t,
      companyId: ctx.companyId,
      supplyDate: replaces?.supplyDate ?? today,
      buyer: buyer ? json(buyer) : null,
      seller: json(seller),
      feeProfile: json(feeProfile),
      vatBreakdown: json(vatBreakdown),
      payments: json(payments),
    })
    .execute()
  await ctx.tx
    .insertInto('tax.invoiceLine')
    .values(
      documentLines.map((line, position) => ({
        ...line,
        id: ctx.newId(),
        companyId: ctx.companyId,
        invoiceId: document.id,
        position,
        options: json(line.options),
      })),
    )
    .execute()
  await ctx.emit('tax.invoice_issued', document)
  await ctx.live('tax', { id: document.id })
  return document
}
