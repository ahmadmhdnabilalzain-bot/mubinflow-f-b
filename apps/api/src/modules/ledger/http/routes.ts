import { ledgerApi, partnersApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { forbidden } from '../../../platform/errors.ts'
import type { Implement } from '../../../platform/http.ts'
import { addAccount, listAccounts, within } from '../application/accounts.ts'
import { answerAccruals, takeBackAccruals } from '../application/accruals.ts'
import { addAsset, assetSale, disposeAsset, listAssets } from '../application/assets.ts'
import { bank, importBank, matchBankLine, unmatchBankLine } from '../application/bank.ts'
import { bankReport } from '../application/bank-report.ts'
import { accountMonth, accountPeople, saveAccountPerson } from '../application/company-guests.ts'
import { addExpense, cancelExpense, listExpenses } from '../application/expenses.ts'
import { cashForecast, ledgerSettings, saveLedgerSettings } from '../application/forecast.ts'
import {
  accountStatement,
  addOpeningCharge,
  houseAccountChoices,
  listHouseAccounts,
  receiveFromAccount,
  recordReminder,
  saveHouseAccount,
} from '../application/house-accounts.ts'
import { closePeriod, getLock, journal, lateEntries, postManual } from '../application/journal.ts'
import { addLoan, listLoans, payInstalment, settleLoan } from '../application/loans.ts'
import { moneyBalances, transfer } from '../application/money.ts'
import { monthEnd } from '../application/month-end.ts'
import {
  addPartner,
  cancelPartnerPayment,
  changePartner,
  listPartners,
  myShare,
  partnerStatement,
  payPartner,
  setShare,
} from '../application/partners.ts'
import { getPayment, openBills, pay, receiveCheque, settleCheque } from '../application/payables.ts'
import {
  budget,
  corporateTaxPaper,
  exportJournal,
  saveBudget,
  saveCorporateTaxProfile,
} from '../application/planning.ts'
import { answerQuestion, askAboutEntry, entryQuestions } from '../application/questions.ts'
import { addRecurring, listCheques, listRecurring, stopRecurring } from '../application/recurring.ts'
import { renewalRows } from '../application/renewals.ts'
import { ledgerLines, profitNow, statements, today } from '../application/reports.ts'
import { reverseEntry } from '../application/reverse-entry.ts'
import { listVatPayments, recordVatPayment } from '../application/vat-payment.ts'
import { closeYear, fileYear, reopenYear, years } from '../application/year-end.ts'

const ok = { ok: true as const }

const MONEY_WORK = ['ledger.view', 'ledger.record_expenses', 'ledger.pay_suppliers', 'ledger.manage'] as const

export function ledgerRoutes(implement: Implement): void {
  implement(ledgerApi.profitNow, (ctx, { query }) => profitNow(ctx, query))
  implement(ledgerApi.lines, (ctx, { query }) => ledgerLines(ctx, query))
  implement(ledgerApi.statements, (ctx, { query }) => statements(ctx, query))
  implement(ledgerApi.accounts, (ctx) => {
    // The books are shared by all branches, but only for those who work with money.
    if (!MONEY_WORK.some((p) => ctx.can(p))) throw forbidden('ledger.view')
    return listAccounts(ctx)
  })
  implement(ledgerApi.addAccount, (ctx, { body }) => {
    within(ctx, 'ledger.manage', null)
    return addAccount(ctx, body)
  })
  implement(ledgerApi.journal, (ctx, { query }) => {
    within(ctx, 'ledger.view', null)
    return journal(ctx, query)
  })
  implement(ledgerApi.postJournal, async (ctx, { body }) => {
    await postManual(ctx, body)
    return ok
  })
  implement(ledgerApi.entryQuestions, (ctx, { query }) => entryQuestions(ctx, query.limit))
  implement(ledgerApi.askAboutEntry, async (ctx, { params, body }) => {
    await askAboutEntry(ctx, params.id, body.question)
    return ok
  })
  implement(ledgerApi.answerQuestion, async (ctx, { params, body }) => {
    await answerQuestion(ctx, params.id, body.answer)
    return ok
  })
  implement(ledgerApi.reverseEntry, async (ctx, { params, body }) => {
    await reverseEntry(ctx, params.id, body.date, body.unmatch)
    return ok
  })
  implement(ledgerApi.lock, (ctx) => getLock(ctx))
  implement(ledgerApi.closePeriod, async (ctx, { body }) => {
    within(ctx, 'ledger.manage', null)
    await closePeriod(ctx, body.through, await today(ctx))
    return ok
  })

  implement(ledgerApi.listExpenses, (ctx, { query }) => listExpenses(ctx, query))
  implement(partnersApi.list, (ctx) => listPartners(ctx))
  implement(partnersApi.add, (ctx, { body }) => addPartner(ctx, body))
  implement(partnersApi.change, (ctx, { params, body }) => changePartner(ctx, params.id, body))
  implement(partnersApi.share, (ctx, { params, body }) => setShare(ctx, params.id, body))
  implement(partnersApi.pay, (ctx, { params, body }) => payPartner(ctx, params.id, body))
  implement(partnersApi.cancelPayment, (ctx, { params }) => cancelPartnerPayment(ctx, params.id))
  implement(partnersApi.statement, (ctx, { params, query }) => partnerStatement(ctx, params.id, query.month))
  implement(partnersApi.mine, (ctx, { query }) => myShare(ctx, query.month))
  implement(ledgerApi.addExpense, (ctx, { body }) => addExpense(ctx, body))
  implement(ledgerApi.cancelExpense, async (ctx, { params, body }) => {
    await cancelExpense(ctx, params.id, await today(ctx), body?.unmatch)
    return ok
  })
  implement(ledgerApi.listRecurring, async (ctx) => listRecurring(ctx, await today(ctx)))
  implement(ledgerApi.addRecurring, async (ctx, { body }) => {
    await addRecurring(ctx, body, await today(ctx))
    return ok
  })
  implement(ledgerApi.stopRecurring, async (ctx, { params }) => {
    await stopRecurring(ctx, params.id, await today(ctx))
    return ok
  })
  implement(ledgerApi.money, (ctx) => {
    within(ctx, 'ledger.record_expenses', null)
    return moneyBalances(ctx)
  })
  implement(ledgerApi.transfer, async (ctx, { body }) => {
    await transfer(ctx, body)
    return ok
  })

  implement(ledgerApi.openBills, (ctx) => openBills(ctx))
  implement(ledgerApi.pay, (ctx, { body }) => pay(ctx, body))
  implement(ledgerApi.getPayment, (ctx, { params }) => getPayment(ctx, params.id))
  implement(ledgerApi.listCheques, (ctx) => {
    within(ctx, 'ledger.pay_suppliers', null)
    return listCheques(ctx)
  })
  implement(ledgerApi.receiveCheque, async (ctx, { body }) => {
    await receiveCheque(ctx, body, await today(ctx))
    return ok
  })
  implement(ledgerApi.settleCheque, async (ctx, { params, body }) => {
    await settleCheque(ctx, params.id, params.action, body.date)
    return ok
  })

  implement(ledgerApi.bank, (ctx, { query }) => bank(ctx, query.limit))
  implement(ledgerApi.importBank, (ctx, { body }) => importBank(ctx, body.rows))
  implement(ledgerApi.matchBankLine, async (ctx, { params, body }) => {
    await matchBankLine(ctx, params.id, body)
    return ok
  })
  implement(ledgerApi.unmatchBankLine, async (ctx, { params }) => {
    await unmatchBankLine(ctx, params.id)
    return ok
  })

  implement(ledgerApi.renewals, (ctx) => renewalRows(ctx, localDate(ctx.now)))
  implement(ledgerApi.cashForecast, (ctx, { query }) => cashForecast(ctx, query))
  implement(ledgerApi.settings, (ctx) => ledgerSettings(ctx))
  implement(ledgerApi.saveSettings, (ctx, { body }) => saveLedgerSettings(ctx, body))
  implement(ledgerApi.corporateTax, (ctx, { query }) =>
    corporateTaxPaper(ctx, query.year, query.addBackFils ?? 0),
  )
  implement(ledgerApi.saveCorporateTaxProfile, (ctx, { body }) => saveCorporateTaxProfile(ctx, body))
  implement(ledgerApi.budget, (ctx, { query }) => budget(ctx, query.month, query.branchId))
  implement(ledgerApi.saveBudget, async (ctx, { body }) => {
    await saveBudget(ctx, body)
    return ok
  })
  implement(ledgerApi.exportJournal, (ctx, { query }) => exportJournal(ctx, query))

  implement(ledgerApi.listAssets, (ctx) => listAssets(ctx))
  implement(ledgerApi.addAsset, async (ctx, { body }) => {
    await addAsset(ctx, body)
    return ok
  })
  implement(ledgerApi.disposeAsset, async (ctx, { params, body }) => {
    await disposeAsset(ctx, params.id, body)
    return ok
  })
  implement(ledgerApi.assetSale, (ctx, { params }) => assetSale(ctx, params.id))
  implement(ledgerApi.listLoans, (ctx) => listLoans(ctx))
  implement(ledgerApi.addLoan, async (ctx, { body }) => {
    await addLoan(ctx, body)
    return ok
  })
  implement(ledgerApi.payInstalment, async (ctx, { params, body }) => {
    await payInstalment(ctx, params.id, body)
    return ok
  })
  implement(ledgerApi.settleLoan, async (ctx, { params, body }) => {
    await settleLoan(ctx, params.id, body)
    return ok
  })
  implement(ledgerApi.lateEntries, (ctx, { query }) => {
    within(ctx, 'ledger.view', null)
    return lateEntries(ctx, query.limit)
  })

  implement(ledgerApi.houseAccounts, (ctx) => listHouseAccounts(ctx))
  implement(ledgerApi.accountPeople, (ctx, { params }) => accountPeople(ctx, params.id))
  implement(ledgerApi.saveAccountPerson, async (ctx, { params, body }) => {
    await saveAccountPerson(ctx, params.id, params.personId, body)
    return ok
  })
  implement(ledgerApi.accountMonth, (ctx, { params, query }) => accountMonth(ctx, params.id, query.month))
  implement(ledgerApi.houseAccountChoices, (ctx) => houseAccountChoices(ctx))
  implement(ledgerApi.saveHouseAccount, async (ctx, { params, body }) => {
    await saveHouseAccount(ctx, params.id, body)
    return ok
  })
  implement(ledgerApi.accountStatement, (ctx, { params, query }) => accountStatement(ctx, params.id, query))
  implement(ledgerApi.receiveFromAccount, async (ctx, { params, body }) => {
    await receiveFromAccount(ctx, params.id, body)
    return ok
  })
  implement(ledgerApi.addOpeningCharge, async (ctx, { params, body }) => {
    await addOpeningCharge(ctx, params.id, body)
    return ok
  })
  implement(ledgerApi.recordReminder, async (ctx, { params }) => {
    await recordReminder(ctx, params.id)
    return ok
  })
  implement(ledgerApi.bankReport, (ctx) => bankReport(ctx))
  implement(ledgerApi.answerAccruals, (ctx, { body }) => answerAccruals(ctx, body))
  implement(ledgerApi.takeBackAccruals, async (ctx, { body }) => {
    await takeBackAccruals(ctx, body.month)
    return ok
  })
  implement(ledgerApi.monthEnd, (ctx, { query }) => monthEnd(ctx, query.month))
  implement(ledgerApi.years, (ctx) => years(ctx))
  implement(ledgerApi.closeYear, async (ctx, { body }) => {
    await closeYear(ctx, body.yearEnd)
    return ok
  })
  implement(ledgerApi.reopenYear, async (ctx, { body }) => {
    await reopenYear(ctx, body.yearEnd)
    return ok
  })
  implement(ledgerApi.fileYear, async (ctx, { body }) => {
    await fileYear(ctx, body.yearEnd)
    return ok
  })
  implement(ledgerApi.vatPayments, (ctx) => listVatPayments(ctx))
  implement(ledgerApi.recordVatPayment, async (ctx, { body }) => {
    await recordVatPayment(ctx, body)
    return ok
  })
}
