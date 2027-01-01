import { type InvoiceDocument, Sale, type SaleInput } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid } from '../../../platform/errors.ts'
import { getBranch, getCompany } from '../../identity/index.ts'
import { taxDocument } from '../domain/totals.ts'
import { nextDocumentNumber } from './number-series.ts'

/**
 * Turns a settled check into its legal document, in the same transaction that closes the check.
 * Payments must cover the total exactly: change is given before, tips are kept apart.
 */
export async function issueInvoice(ctx: Ctx, input: SaleInput): Promise<InvoiceDocument> {
  const sale = Sale.parse(input)
  const [branch, company] = [await getBranch(ctx, ctx.branch), await getCompany(ctx)]
  const { lines, totals, vatBreakdown } = taxDocument(sale.lines, sale.feeProfile, sale.roundingFils)
  const paid = sale.payments.reduce((s, p) => s + p.amountFils, 0)
  if (paid !== totals.totalFils) {
    throw invalid('payment_mismatch', `Paid ${paid} fils for a bill of ${totals.totalFils} fils`)
  }
  const { lines: _lines, roundingFils: _rounding, ...about } = sale
  const document: InvoiceDocument = {
    ...about,
    id: ctx.newId(),
    number: await nextDocumentNumber(ctx, 'invoice'),
    kind: !company.trn ? 'receipt' : sale.buyer ? 'full' : 'simplified',
    branchId: branch.id,
    businessDay: businessDay(ctx.now, branch.closingHour),
    issuedAt: ctx.now.toISOString(),
    lines,
    totals,
  }
  const seller = {
    name: company.name,
    legalName: company.legalName,
    legalNameAr: company.legalNameAr,
    trn: company.trn,
    tradeLicenceNo: branch.tradeLicenceNo ?? company.tradeLicenceNo,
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
  return document
}
