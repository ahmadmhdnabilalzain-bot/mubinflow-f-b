import { type Permission, taxApi } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { forbidden } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { auditFile } from '../application/audit-file.ts'
import { knownBuyers } from '../application/buyers.ts'
import { checkCashLimit } from '../application/cash-limit.ts'
import { saveTaxChoices, taxChoices } from '../application/choices.ts'
import { issueCreditNote } from '../application/credit-note.ts'
import {
  creditNoteReceipt,
  getInvoice,
  listInvoices,
  markPrinted,
  receiptDocument,
} from '../application/documents.ts'
import {
  incomingEInvoices,
  listEInvoices,
  missingEInvoices,
  readiness,
  receiveEInvoices,
  retryEInvoice,
  saveEInvoiceSettings,
} from '../application/einvoicing.ts'
import { feeSettings, saveFeeSettings } from '../application/fee-settings.ts'
import { feeStatement } from '../application/fee-statement.ts'
import { addFreeSupply, freeSupplies } from '../application/free-supplies.ts'
import {
  intercompanyDocument,
  intercompanyState,
  saveIntercompanyAnswer,
} from '../application/intercompany.ts'
import { periodRecords, saveRefundClaim } from '../application/refund-claims.ts'
import { reissueInvoice } from '../application/reissue.ts'
import { saveTaxGroup, taxGroup } from '../application/scope.ts'
import { vatHealth } from '../application/vat-health.ts'
import { saveVatPeriod, vatPeriod } from '../application/vat-period.ts'
import { fileVatReturn, listVatReturns, vatReturn } from '../application/vat-return.ts'

/** Returns of the whole company are not for someone who may only see one branch. */
function wholeCompany(ctx: Ctx, permission: Permission): void {
  if (ctx.actor.kind !== 'system' && !ctx.actor.everywhere.has(permission)) throw forbidden(permission)
}

export function taxRoutes(implement: Implement): void {
  implement(taxApi.knownBuyers, (ctx, { query }) => knownBuyers(ctx, query.search))
  implement(taxApi.listInvoices, (ctx, { query }) => listInvoices(ctx, query))
  implement(taxApi.getInvoice, (ctx, { params }) => getInvoice(ctx, params.id))
  implement(taxApi.createCreditNote, (ctx, { body }) => issueCreditNote(ctx, body))
  implement(taxApi.reissueInvoice, (ctx, { params, body }) => reissueInvoice(ctx, params.id, body.buyer))
  implement(taxApi.invoiceDocument, (ctx, { params }) => receiptDocument(ctx, params.id))
  implement(taxApi.creditNotePrint, (ctx, { params }) => creditNoteReceipt(ctx, params.id))
  implement(taxApi.markPrinted, async (ctx, { params }) => {
    await markPrinted(ctx, params.id)
    return { ok: true as const }
  })
  implement(taxApi.feeSettings, (ctx) => feeSettings(ctx))
  implement(taxApi.saveFeeSettings, (ctx, { body }) => saveFeeSettings(ctx, body))
  implement(taxApi.feeStatement, (ctx, { query }) => feeStatement(ctx, query.month))

  implement(taxApi.checkCashLimit, (ctx, { body }) => checkCashLimit(ctx, body))

  implement(taxApi.periodRecords, (ctx, { query }) => periodRecords(ctx, query.periodTo))
  implement(taxApi.saveRefundClaim, (ctx, { body }) => saveRefundClaim(ctx, body))
  implement(taxApi.choices, (ctx) => taxChoices(ctx))
  implement(taxApi.saveChoices, (ctx, { body }) => {
    wholeCompany(ctx, 'tax.manage_settings')
    return saveTaxChoices(ctx, body)
  })

  implement(taxApi.freeSupplies, (ctx, { query }) => {
    wholeCompany(ctx, 'tax.view')
    return freeSupplies(ctx, query.entityId)
  })
  implement(taxApi.addFreeSupply, (ctx, { body }) => {
    wholeCompany(ctx, 'tax.file_returns')
    return addFreeSupply(ctx, body)
  })

  implement(taxApi.vatPeriod, (ctx) => {
    wholeCompany(ctx, 'tax.view')
    return vatPeriod(ctx)
  })
  implement(taxApi.saveVatPeriod, (ctx, { body }) => {
    wholeCompany(ctx, 'tax.file_returns')
    return saveVatPeriod(ctx, body)
  })
  implement(taxApi.vatHealth, (ctx) => {
    wholeCompany(ctx, 'tax.view')
    return vatHealth(ctx)
  })
  implement(taxApi.vatReturn, (ctx, { query }) => {
    wholeCompany(ctx, 'tax.view')
    return vatReturn(ctx, query)
  })
  implement(taxApi.listVatReturns, (ctx, { query }) => {
    wholeCompany(ctx, 'tax.view')
    return listVatReturns(ctx, query.entityId)
  })
  implement(taxApi.taxGroup, (ctx) => {
    wholeCompany(ctx, 'tax.view')
    return taxGroup(ctx)
  })
  implement(taxApi.saveTaxGroup, (ctx, { body }) => {
    wholeCompany(ctx, 'tax.file_returns')
    return saveTaxGroup(ctx, body)
  })
  implement(taxApi.intercompany, (ctx) => {
    wholeCompany(ctx, 'tax.view')
    return intercompanyState(ctx)
  })
  implement(taxApi.saveIntercompany, (ctx, { body }) => {
    wholeCompany(ctx, 'tax.file_returns')
    return saveIntercompanyAnswer(ctx, body.answer)
  })
  implement(taxApi.intercompanyDocument, (ctx, { params }) => {
    wholeCompany(ctx, 'tax.view')
    return intercompanyDocument(ctx, params.id)
  })
  implement(taxApi.fileVatReturn, (ctx, { body }) => {
    wholeCompany(ctx, 'tax.file_returns')
    return fileVatReturn(ctx, body)
  })
  implement(taxApi.auditFile, (ctx, { query }) => {
    wholeCompany(ctx, 'tax.export_audit_file')
    return auditFile(ctx, query)
  })

  implement(taxApi.readiness, (ctx) => {
    wholeCompany(ctx, 'tax.view')
    return readiness(ctx)
  })
  implement(taxApi.saveEInvoiceSettings, (ctx, { body }) => {
    wholeCompany(ctx, 'tax.manage_einvoicing')
    return saveEInvoiceSettings(ctx, body)
  })
  implement(taxApi.listEInvoices, (ctx, { query }) => {
    wholeCompany(ctx, 'tax.manage_einvoicing')
    return listEInvoices(ctx, query)
  })
  implement(taxApi.retryEInvoice, (ctx, { params }) => {
    wholeCompany(ctx, 'tax.manage_einvoicing')
    return retryEInvoice(ctx, params.id)
  })
  implement(taxApi.missingEInvoices, (ctx, { query }) => {
    wholeCompany(ctx, 'tax.view')
    return missingEInvoices(ctx, query.limit)
  })
  implement(taxApi.listIncoming, (ctx) => {
    wholeCompany(ctx, 'tax.manage_einvoicing')
    return incomingEInvoices(ctx)
  })
  implement(taxApi.checkIncoming, async (ctx) => {
    wholeCompany(ctx, 'tax.manage_einvoicing')
    return { received: await receiveEInvoices(ctx) }
  })
}
