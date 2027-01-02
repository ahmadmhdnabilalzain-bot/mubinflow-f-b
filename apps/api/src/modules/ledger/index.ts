import { type AppModule, on, onArrival } from '../../platform/module.ts'
import { assetsAfterCredit, assetsFromBill } from './application/assets.ts'
import { warnLowCash } from './application/forecast.ts'
import * as h from './application/handlers.ts'
import { chargesArrived, warnOverdue } from './application/house-accounts.ts'
import { noteLateArrivals } from './application/year-end.ts'

export { claimsWithoutPaper } from './application/expenses.ts'

import { remindOfDueBills } from './application/payables.ts'
import { watchCorporateTax } from './application/planning.ts'
import { recognise } from './application/recurring.ts'
import { today } from './application/reports.ts'
import { matchStock } from './application/stock-worth.ts'
import { ledgerRoutes } from './http/routes.ts'

/** The only file other modules may import from ledger. */
export { auditJournal } from './application/audit-journal.ts'
export { sealedBooks } from './application/figures.ts'
export { ledgerSettings, saveFilingPeriod } from './application/forecast.ts'
export {
  chargeHouseAccount,
  collectFromAccount,
  houseAccountChoices,
  houseAccountCompanies,
  houseAccountName,
  listHouseAccounts,
  paymentsOnNoAccount,
} from './application/house-accounts.ts'
export { receiveFromCustomer } from './application/receipts.ts'
export { dayTakings, profitNowFigures } from './application/reports.ts'
export const ledgerModule: AppModule = {
  name: 'ledger',
  routes: ledgerRoutes,
  handlers: [
    on('tax.invoice_issued', 'ledger.invoice', h.onInvoice),
    on('tax.credit_note_issued', 'ledger.credit_note', h.onCreditNote),
    on('payments.captured', 'ledger.payment', h.onCaptured),
    on('payments.refunded', 'ledger.refund', h.onRefunded),
    on('payments.cash_moved', 'ledger.cash_moved', h.onCashMoved),
    on('payments.chargeback', 'ledger.chargeback', h.onChargeback),
    on('payments.shift_closed', 'ledger.shift_closed', h.onShiftClosed),
    on('payments.settled', 'ledger.settlement', h.onSettlement),
    on('stock.sale_costed', 'ledger.sale_cost', h.onSaleCost),
    on('stock.value_changed', 'ledger.stock_value', h.onStockValue),
    on('purchasing.goods_received', 'ledger.goods_received', h.onGoods),
    on('purchasing.returnable_moved', 'ledger.returnable', h.onReturnable),
    on('purchasing.bill_posted', 'ledger.bill', h.onBill),
    on('purchasing.supplier_credit_posted', 'ledger.supplier_credit', h.onSupplierCredit),
    on('purchasing.rebate_received', 'ledger.rebate', h.onRebate),
    on('purchasing.bill_posted', 'ledger.assets', assetsFromBill),
    on('purchasing.supplier_credit_posted', 'ledger.asset_credit', assetsAfterCredit),
    on('people.payroll_approved', 'ledger.payroll', h.onPayroll),
    on('people.payroll_paid', 'ledger.payroll_paid', h.onPayrollPaid),
    on('people.advance_paid', 'ledger.advance', h.onAdvance),
    on('compliance.fine_paid', 'ledger.fine', h.onFinePaid),
    on('guests.points_changed', 'ledger.points', h.onPoints),
    on('guests.credit_changed', 'ledger.stored_value', h.onCreditChange),
    onArrival(['ledger.charge'], 'ledger.account_charges_arrived', (ctx, { table, ids }) =>
      chargesArrived(ctx, table, ids),
    ),
    onArrival(['ledger.entry'], 'ledger.late_into_closed_year', (ctx, { table, ids }) =>
      noteLateArrivals(ctx, table, ids),
    ),
    on('nightlife.debt_written_off', 'ledger.bad_debt', h.onBadDebt),
    on('guests.credit_changed', 'ledger.opening_credit', h.onOpeningCredit),
  ],
  schedules: [
    {
      name: 'ledger.repeating_costs',
      every: { day: '00:05' },
      // Bookkeeping of the whole company: the cloud's work, as twice-booked rent would be.
      each: 'company',
      run: async (ctx) => recognise(ctx, await today(ctx)),
    },
    { name: 'ledger.stock_worth', every: { day: '05:30' }, each: 'company', run: matchStock },
    { name: 'ledger.bills_due', every: { day: '07:15' }, each: 'company', run: remindOfDueBills },
    { name: 'ledger.cash_warning', every: { day: '07:00' }, each: 'company', run: warnLowCash },
    { name: 'ledger.overdue_accounts', every: { day: '09:20' }, each: 'company', run: warnOverdue },
    { name: 'ledger.corporate_tax_due', every: { day: '07:45' }, each: 'company', run: watchCorporateTax },
  ],
}
