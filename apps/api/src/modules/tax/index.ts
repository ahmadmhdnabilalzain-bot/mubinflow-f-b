import { type AppModule, on } from '../../platform/module.ts'
import { describeTaxApprovals } from './application/approval-subjects.ts'
import {
  queueCreditNote,
  queueInvoice,
  receiveEInvoices,
  sendDueEInvoices,
  warnDueEInvoices,
} from './application/einvoicing.ts'
import { noteTransfer } from './application/intercompany.ts'
import {
  noteCashPayment,
  purchaseFromBill,
  purchaseFromCredit,
  purchaseFromExpense,
  purchaseFromPayout,
  purchaseFromRebate,
  saleFromAsset,
} from './application/purchases.ts'
import { watchRegistration, watchVatReturns } from './application/reminders.ts'
import { taxRoutes } from './http/routes.ts'

export { taxChoices } from './application/choices.ts'
/** The only file other modules may import from tax. */
export { issueCreditNote } from './application/credit-note.ts'
export { salesByDay } from './application/daily-sales.ts'
export {
  creditNoteReceipt,
  getInvoice,
  markPrinted,
  receiptDocument,
  refundsOfInvoices,
} from './application/documents.ts'
export { incomingEInvoices, markIncomingUsed } from './application/einvoicing.ts'
export { type DocumentFilter, documentsFor, type TaxDocuments } from './application/export.ts'
export { feeProfile } from './application/fee-profile.ts'
export { feeSettings } from './application/fee-settings.ts'
export { issueAdvanceInvoice, issueInvoice } from './application/issue-invoice.ts'
export { lastSales } from './application/last-sales.ts'

import { reserveSeries } from './application/number-series.ts'
import { warnVatHealth } from './application/vat-health.ts'

export { reserveSeries, startNewSeries, startSeriesAfterRestore } from './application/number-series.ts'
export { invoicesOfGuests } from './application/of-guest.ts'
export { reissueInvoice } from './application/reissue.ts'
export { latestInvoices } from './application/samples.ts'
export { vatPeriod } from './application/vat-period.ts'
export { listVatReturns } from './application/vat-return.ts'
export { type TaxedDocument, taxDocument } from './domain/totals.ts'

describeTaxApprovals()

export { creditNoteStake, invoiceStake } from './application/approval-subjects.ts'
export const taxModule: AppModule = {
  name: 'tax',
  routes: taxRoutes,
  handlers: [
    on('stock.value_changed', 'tax.intercompany', noteTransfer),
    // Reserved here at once: a venue's own server may not choose its own, two could choose the same.
    on('identity.branch_moved', 'tax.reserve_series', async (ctx, { branchId, entityId }) => {
      await reserveSeries(ctx, branchId, { id: entityId })
    }),
    on('tax.invoice_issued', 'tax.queue_einvoice', queueInvoice),
    on('tax.credit_note_issued', 'tax.queue_einvoice_credit', queueCreditNote),
    on('purchasing.bill_posted', 'tax.purchase_from_bill', purchaseFromBill),
    on('purchasing.supplier_credit_posted', 'tax.purchase_from_credit', purchaseFromCredit),
    on('purchasing.rebate_received', 'tax.purchase_from_rebate', purchaseFromRebate),
    on('ledger.expense_recorded', 'tax.purchase_from_expense', purchaseFromExpense),
    on('ledger.supplier_paid', 'tax.cash_paid_to_supplier', noteCashPayment),
    on('payments.settled', 'tax.purchase_from_payout', purchaseFromPayout),
    on('ledger.asset_sold', 'tax.sale_from_asset', saleFromAsset),
  ],
  schedules: [
    {
      name: 'tax.send_einvoices',
      every: { minutes: 1 },
      // Only the cloud talks to the provider: a venue queues, and the row travels up.
      each: 'company',
      run: async (ctx) => {
        await sendDueEInvoices(ctx)
      },
    },
    {
      name: 'tax.vat_health',
      every: { day: '07:30' },
      each: 'company',
      run: warnVatHealth,
    },
    {
      name: 'tax.receive_einvoices',
      every: { hour: true },
      each: 'company',
      run: async (ctx) => {
        await receiveEInvoices(ctx)
      },
    },
    {
      name: 'tax.deadlines',
      every: { day: '07:30' },
      // One company, one set of returns: the cloud's work.
      each: 'company',
      run: async (ctx) => {
        await watchRegistration(ctx)
        await watchVatReturns(ctx)
        await warnDueEInvoices(ctx)
      },
    },
  ],
}
