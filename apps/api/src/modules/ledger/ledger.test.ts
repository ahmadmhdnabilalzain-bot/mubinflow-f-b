import { type EventName, type EventPayload, identityApi, ledgerApi, peopleApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveFile } from '../../platform/files.ts'
import { feeProfile, issueCreditNote, issueInvoice } from '../tax/index.ts'
import { accountIds } from './application/accounts.ts'
import { closePeriod, reverse, writeEntry } from './application/journal.ts'
import { remindOfDueBills } from './application/payables.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const ids = () => crypto.randomUUID()
const registered = async () => {
  const company = await t.company({ address: 'Marina Walk 1' })
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  return company
}
const emit = <N extends EventName>(company: TestCompany, name: N, payload: EventPayload<N>) =>
  t.as(company, (ctx) => ctx.emit(name, payload))

const sell = (company: TestCompany, amountFils: number) =>
  t.as(company, async (ctx) =>
    issueInvoice(ctx, {
      checkId: ids(),
      orderId: null,
      orderNumber: '1',
      channel: 'waiter',
      guestId: null,
      staffId: null,
      tableName: 'T1',
      covers: 2,
      buyer: null,
      feeProfile: await feeProfile(ctx, { channel: 'waiter' }),
      lines: [
        {
          lineId: ids(),
          menuItemId: null,
          name: 'Lunch',
          nameAr: 'غداء',
          type: 'food',
          qty: 1_000,
          soldBy: 'portion',
          unitPriceFils: amountFils,
          options: [],
          grossFils: amountFils,
          discountFils: 0,
          amountFils,
          vatCategory: 'S',
          chargeable: true,
        },
      ],
      payments: [{ paymentId: ids(), method: 'card', amountFils, tipFils: 500 }],
    }),
  )

const balance = async (company: TestCompany) => {
  const s = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-12-31' },
  })
  const net = new Map(s.trialBalance.map((r) => [r.code, r.debitFils - r.creditFils]))
  expect(s.trialBalance.reduce((sum, r) => sum + r.debitFils - r.creditFils, 0)).toBe(0)
  return { s, of: (code: string) => net.get(code) ?? 0 }
}

const bill = (totalFils: number, extra: Partial<EventPayload<'purchasing.bill_posted'>> = {}) => {
  const vatFils = Math.round((totalFils * 5) / 105)
  return {
    billId: ids(),
    supplierId: ids(),
    supplierName: 'Green Farm',
    number: 'F-9',
    date: '2027-01-01',
    dueDate: '2027-01-20',
    lines: [{ account: 'cleaning', description: 'soap', netFils: totalFils - vatFils, vatFils }],
    netFils: totalFils - vatFils,
    vatFils,
    totalFils,
    recoverableVatFils: vatFils,
    ...extra,
  }
}

describe('posting from events', () => {
  it('books a sale, its payment and its refund once each', async () => {
    const company = await registered()
    const invoice = await sell(company, 10_500)
    const paymentId = invoice.payments[0]?.paymentId as string
    const captured = {
      paymentId,
      purpose: 'check' as const,
      referenceId: ids(),
      method: 'card' as const,
      amountFils: 10_500,
      tipFils: 500,
      guestId: null,
      staffId: null,
      shiftId: null,
      businessDay: '2027-01-01',
    }
    // The same money announced by the till, and the sale delivered twice.
    await emit(company, 'payments.captured', captured)
    await emit(company, 'tax.invoice_issued', invoice)
    await emit(company, 'payments.captured', captured)
    await t.drainEvents()
    let books = await balance(company)
    expect(books.of('1200')).toBe(11_000)
    expect(books.of('1240')).toBe(0)
    expect(books.of('2400')).toBe(-500)
    expect(books.s.profitFils).toBe(invoice.totals.netFils + invoice.totals.serviceChargeFils)
    expect(books.of('2200')).toBe(-invoice.totals.vatFils)

    await t.as(company, (ctx) => issueCreditNote(ctx, { invoiceId: invoice.id, reason: 'Wrong bill' }))
    await emit(company, 'payments.refunded', { ...captured, refundId: ids(), reason: 'Wrong bill' })
    await t.drainEvents()
    books = await balance(company)
    expect(books.s.profitFils).toBe(0)
    expect(books.of('1200')).toBe(0)
    expect(books.of('1240')).toBe(0)
  })

  it('shows profit with the costs that go with the sales, and estimates nothing without a payroll', async () => {
    const company = await registered()
    await sell(company, 10_500)
    await emit(company, 'stock.sale_costed', {
      orderId: ids(),
      channel: 'waiter',
      businessDay: '2027-01-01',
      costFils: 3_000,
      lines: [{ lineId: ids(), menuItemId: ids(), costFils: 3_000, incomplete: false }],
    })
    await t.drainEvents()
    const now = await company.owner.call(ledgerApi.profitNow)
    const today = now.periods[0]
    expect(today?.current).toMatchObject({ salesFils: 10_000, foodFils: 3_000, leftFils: 7_000 })
    const behind = await company.owner.call(ledgerApi.lines, {
      query: { from: '2027-01-01', to: '2027-01-01', group: 'food' },
    })
    expect(behind.items.map((l) => l.amountFils)).toEqual([3_000])
  })
})

describe('a payout announced before its payments are booked', () => {
  it('clears the account of its method all the same', async () => {
    const company = await registered()
    await emit(company, 'payments.settled', {
      settlementId: ids(),
      provider: 'Gateway',
      method: 'online',
      date: '2027-01-01',
      grossFils: 10_000,
      feeFils: 200,
      feeVatFils: 10,
      netFils: 9_790,
      paymentIds: [ids()],
    })
    await t.drainEvents()
    const books = await balance(company)
    expect(books.of('1210')).toBe(-10_000)
    expect(books.of('1200')).toBe(0)
  })
})

describe('the books themselves', () => {
  it('cannot be unbalanced or changed, also by going past the application', async () => {
    const company = await t.company()
    const accounts = await company.owner.call(ledgerApi.accounts)
    await expect(
      t.as(company, async (ctx) => {
        const id = ctx.newId()
        await sql`insert into ledger.entry(id, company_id, date, memo_key, source_type, source_key, line_count, posted_at)
          values (${id}, ${ctx.companyId}, '2027-01-01', 'x', 'test', 'x', 2, now())`.execute(ctx.tx)
        for (const [position, debit] of [
          [0, 100],
          [1, 50],
        ]) {
          await sql`insert into ledger.line(id, company_id, entry_id, position, account_id, date, debit_fils, credit_fils)
            values (${ctx.newId()}, ${ctx.companyId}, ${id}, ${position}, ${accounts[0]?.id}, '2027-01-01', ${debit}, 0)`.execute(
            ctx.tx,
          )
        }
      }),
    ).rejects.toThrow()
    await emit(company, 'stock.value_changed', {
      sourceId: ids(),
      kind: 'waste',
      valueFils: -900,
      businessDay: '2027-01-01',
    })
    await t.drainEvents()
    await expect(
      t.as(company, (ctx) => sql`update ledger.line set debit_fils = 1`.execute(ctx.tx)),
    ).rejects.toThrow()
    await expect(t.as(company, (ctx) => sql`delete from ledger.entry`.execute(ctx.tx))).rejects.toThrow()
  })

  it('refuses entries in closed days, moves late events forward and corrects by reversing', async () => {
    const company = await t.company()
    const accounts = await company.owner.call(ledgerApi.accounts)
    const id = (code: string) => accounts.find((a) => a.code === code)?.id as string
    const lines = [
      { accountId: id('1100'), debitFils: 5_000, creditFils: 0 },
      { accountId: id('3000'), debitFils: 0, creditFils: 5_000 },
    ]
    await company.owner.call(ledgerApi.postJournal, {
      body: { date: '2027-01-01', branchId: null, note: 'Capital', lines },
    })
    await expect(
      company.owner.call(ledgerApi.closePeriod, { body: { through: '2027-01-01' } }),
    ).rejects.toMatchObject({
      code: 'period_open',
    })
    await company.owner.call(ledgerApi.closePeriod, { body: { through: '2026-12-31' } })
    await expect(
      company.owner.call(ledgerApi.postJournal, {
        body: { date: '2026-12-31', branchId: null, note: 'Late', lines },
      }),
    ).rejects.toMatchObject({ code: 'period_closed' })
    await emit(company, 'stock.value_changed', {
      sourceId: ids(),
      kind: 'waste',
      valueFils: -900,
      businessDay: '2026-12-30',
    })
    await t.drainEvents()
    const journal = await company.owner.call(ledgerApi.journal)
    const waste = journal.items.find((e) => e.memoKey === 'stock_waste')
    expect(waste?.date).toBe('2027-01-01')
    await company.owner.call(ledgerApi.reverseEntry, {
      params: { id: waste?.id as string },
      body: { date: '2027-01-01' },
    })
    await expect(
      company.owner.call(ledgerApi.reverseEntry, {
        params: { id: waste?.id as string },
        body: { date: '2027-01-01' },
      }),
    ).rejects.toMatchObject({ code: 'already_reversed' })
    expect((await balance(company)).of('5100')).toBe(0)
    await expect(
      company.owner.call(ledgerApi.postJournal, {
        body: {
          date: '2027-01-01',
          branchId: null,
          note: 'Bad',
          lines: [lines[0] as (typeof lines)[number], { accountId: id('3000'), debitFils: 0, creditFils: 1 }],
        },
      }),
    ).rejects.toThrow()
  })

  it('keeps each company to itself and asks for the permission', async () => {
    const a = await t.company()
    const b = await t.company()
    await emit(a, 'stock.value_changed', {
      sourceId: ids(),
      kind: 'waste',
      valueFils: -900,
      businessDay: '2027-01-01',
    })
    await t.drainEvents()
    expect((await b.owner.call(ledgerApi.journal)).items).toEqual([])
    const cashier = await t.person(a, 'cashier')
    for (const endpoint of [ledgerApi.profitNow, ledgerApi.openBills, ledgerApi.journal]) {
      await expect(cashier.call(endpoint)).rejects.toMatchObject({ code: 'forbidden' })
    }
    const manager = await t.person(a, 'manager', { branchId: a.branchId })
    await expect(manager.call(ledgerApi.journal)).rejects.toMatchObject({ code: 'forbidden' })
    const profit = await manager.call(ledgerApi.profitNow, { query: { branchId: a.branchId } })
    expect(profit.periods.map((p) => p.period)).toEqual(['today', 'week', 'month', 'last_month'])
    // The whole of the month that ended, beside the whole of the one before.
    expect(profit.periods.at(-1)).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-31',
      previousFrom: '2026-11-01',
      previousTo: '2026-11-30',
    })
    await expect(manager.call(ledgerApi.profitNow)).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('paying suppliers', () => {
  it('never pays more than is open, also when two people pay together', async () => {
    const company = await registered()
    const posted = bill(10_500)
    await emit(company, 'purchasing.bill_posted', posted)
    await emit(company, 'purchasing.bill_posted', posted)
    await t.drainEvents()
    const pay = () =>
      company.owner.call(ledgerApi.pay, {
        body: { date: '2027-01-01', method: 'bank', bills: [{ billId: posted.billId, amountFils: 7_000 }] },
      })
    const both = await Promise.allSettled([pay(), pay()])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(await company.owner.call(ledgerApi.openBills)).toMatchObject([{ openFils: 3_500 }])
    const books = await balance(company)
    expect(books.of('2000')).toBe(-3_500)
    expect(books.of('1100')).toBe(-7_000)
    expect(books.of('1500')).toBe(500)
  })

  it('reminds of bills due soon or late, and only again when something changed', async () => {
    const company = await registered()
    await emit(company, 'purchasing.bill_posted', bill(10_500, { dueDate: '2027-01-03' }))
    await emit(company, 'purchasing.bill_posted', bill(21_000, { dueDate: '2027-02-20', number: 'F-10' }))
    await t.drainEvents()
    const told = async () => {
      await t.as(company, remindOfDueBills)
      return t.as(company, (ctx) =>
        ctx.tx
          .selectFrom('platform.notification')
          .select(['severity', 'params'])
          .where('kind', '=', 'ledger.bills_due')
          .orderBy('createdAt')
          .orderBy('id')
          .execute(),
      )
    }
    expect(await told()).toMatchObject([
      { severity: 'info', params: { count: 1, overdue: 0, amount: '105.00' } },
    ])
    expect(await told()).toHaveLength(1)
    t.clock.advance({ days: 4 })
    const after = await told()
    t.clock.advance({ days: -4 })
    expect(after).toMatchObject([{}, { severity: 'warning', params: { count: 1, overdue: 1 } }])
  })

  it('leaves the bill open again when a cheque bounces', async () => {
    const company = await t.company()
    const posted = bill(10_500)
    await emit(company, 'purchasing.bill_posted', posted)
    await t.drainEvents()
    await company.owner.call(ledgerApi.pay, {
      body: {
        date: '2027-01-01',
        method: 'cheque',
        reference: '000123',
        chequeDate: '2027-02-01',
        bills: [{ billId: posted.billId, amountFils: 10_500 }],
      },
    })
    expect(await company.owner.call(ledgerApi.openBills)).toEqual([])
    const [cheque] = await company.owner.call(ledgerApi.listCheques)
    await company.owner.call(ledgerApi.settleCheque, {
      params: { id: cheque?.id as string, action: 'bounce' },
      body: { date: '2027-01-01' },
    })
    expect(await company.owner.call(ledgerApi.openBills)).toMatchObject([{ openFils: 10_500 }])
    const books = await balance(company)
    expect(books.of('2000')).toBe(-10_500)
    expect(books.of('2020')).toBe(0)
    await t.drainEvents()
  })
})

describe('money, bank and what is coming', () => {
  it('records an expense, matches the bank statement and warns before money runs short', async () => {
    const company = await registered()
    const accounts = await company.owner.call(ledgerApi.accounts)
    const id = (code: string) => accounts.find((a) => a.code === code)?.id as string
    await company.owner.call(ledgerApi.transfer, {
      body: {
        date: '2027-01-01',
        fromAccountId: id('3000'),
        toAccountId: id('1100'),
        amountFils: 1_000_000,
        branchId: null,
      },
    })
    const expense = await company.owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-01',
        accountId: id('6110'),
        grossFils: 21_000,
        vatFils: 1_000,
        paidFrom: 'bank',
        supplierName: 'Power Co',
        branchId: null,
      },
    })
    const rows = [
      { date: '2027-01-02', description: 'Power Co', amountFils: -21_000 },
      { date: '2027-01-02', description: 'Bank charges', amountFils: -2_500 },
    ]
    expect(await company.owner.call(ledgerApi.importBank, { body: { rows } })).toEqual({ added: 2, known: 0 })
    expect(await company.owner.call(ledgerApi.importBank, { body: { rows } })).toEqual({ added: 0, known: 2 })
    const bank = await company.owner.call(ledgerApi.bank)
    const power = bank.lines.find((l) => l.description === 'Power Co')
    const suggestion = power?.suggestions[0]
    await company.owner.call(ledgerApi.matchBankLine, {
      params: { id: power?.id as string },
      body: { kind: 'entry', targetId: suggestion?.id as string },
    })
    const charges = bank.lines.find((l) => l.description === 'Bank charges')
    await company.owner.call(ledgerApi.matchBankLine, {
      params: { id: charges?.id as string },
      body: { kind: 'new', accountId: id('6900'), branchId: null },
    })
    expect(await company.owner.call(ledgerApi.bank)).toMatchObject({ notInBooksFils: 0, booksFils: 976_500 })

    await company.owner.call(ledgerApi.addRecurring, {
      body: {
        name: 'Rent',
        accountId: id('6100'),
        branchId: company.branchId,
        totalFils: 12_600_000,
        vatFils: 600_000,
        startsOn: '2027-01-01',
        months: 12,
        payments: [
          { date: '2027-01-15', amountFils: 6_300_000, number: '1' },
          { date: '2027-07-15', amountFils: 6_300_000, number: '2' },
        ],
      },
    })
    const books = await balance(company)
    expect(books.of('6100')).toBe(1_000_000)
    await company.owner.call(ledgerApi.saveSettings, {
      body: { minimumCashFils: 100_000, vatPeriodMonths: 3, vatFirstMonth: 1 },
    })
    const coming = await company.owner.call(ledgerApi.cashForecast)
    expect(coming.nowFils).toBe(976_500)
    expect(coming.weeks).toHaveLength(13)
    expect(coming.warningWeek).toBe('2027-01-15')
    const without = await company.owner.call(ledgerApi.cashForecast, {
      query: { amountFils: 20_000_000, date: '2027-01-02', monthly: 'false' },
    })
    expect(without.warningWeek).toBeNull()

    // It is matched to the statement, so cancelling it has to be meant.
    await expect(
      company.owner.call(ledgerApi.cancelExpense, { params: { id: expense.id } }),
    ).rejects.toMatchObject({ code: 'entry_matched' })
    await company.owner.call(ledgerApi.cancelExpense, {
      params: { id: expense.id },
      body: { unmatch: true },
    })
    await expect(
      company.owner.call(ledgerApi.cancelExpense, { params: { id: expense.id } }),
    ).rejects.toMatchObject({ code: 'already_cancelled' })
    const exported = await company.owner.call(ledgerApi.exportJournal, {
      query: { from: '2027-01-01', to: '2027-01-31', format: 'xero' },
    })
    expect(exported.content).toContain('*AccountCode')
    const tax = await company.owner.call(ledgerApi.corporateTax, { query: { year: 2027 } })
    expect(tax).toMatchObject({ smallBusinessRelief: true, taxFils: 0 })
    await company.owner.call(ledgerApi.saveBudget, {
      body: { month: '2027-01', branchId: null, rows: [{ group: 'other', amountFils: 900_000 }] },
    })
    const budget = await company.owner.call(ledgerApi.budget, { query: { month: '2027-01' } })
    expect(budget.find((r) => r.group === 'other')?.budgetFils).toBe(900_000)
    await t.drainEvents()
  })
})

describe('equipment', () => {
  it('is paid once and written off month by month, with its VAT claimed once', async () => {
    const company = await registered()
    await company.owner.call(ledgerApi.addAsset, {
      body: {
        name: 'Oven',
        branchId: company.branchId,
        grossFils: 1_260_000,
        vatFils: 60_000,
        boughtOn: '2027-01-01',
        months: 60,
        paidFrom: 'bank',
      },
    })
    const books = await balance(company)
    expect(books.of('1700')).toBe(1_200_000)
    expect(books.of('1710')).toBe(-20_000)
    expect(books.of('6350')).toBe(20_000)
    expect(books.of('1500')).toBe(60_000)
    expect(books.of('1100')).toBe(-1_260_000)
    expect(await company.owner.call(ledgerApi.listAssets)).toMatchObject([
      { name: 'Oven', monthlyFils: 20_000, valueFils: 1_180_000, status: 'in_use' },
    ])
  })
})

describe('what people and photos bring', () => {
  it('books a payroll with tips and a leaver so that it balances and counts nothing twice', async () => {
    const company = await registered()
    await emit(company, 'people.payroll_approved', {
      payrollId: ids(),
      month: '2027-01',
      grossFils: 1_000_000,
      deductionsFils: 50_000,
      netFils: 950_000,
      gratuityFils: -80_000,
      employerPensionFils: 10_000,
      byBranch: [{ branchId: company.branchId, grossFils: 1_000_000 }],
      dueOn: '2027-02-01',
      tipsFils: 60_000,
    })
    await t.drainEvents()
    const books = await balance(company)
    expect(books.of('6000')).toBe(940_000)
    expect(books.of('2400')).toBe(60_000)
    expect(books.of('6010')).toBe(-80_000)
    expect(books.of('2110')).toBe(80_000)
    expect(books.of('2100')).toBe(-950_000)
    // Staff cost of the month: gross less tips, plus the change in the provision, plus pension.
    expect(books.of('6000') + books.of('6010') + books.of('6020')).toBe(1_000_000 - 60_000 - 80_000 + 10_000)
  })

  it('shows the photo of a bill only to those who record expenses', async () => {
    const company = await registered()
    const { id: fileId } = await t.as(company, (ctx) =>
      saveFile(ctx, {
        data: Buffer.from('bill'),
        mime: 'application/pdf',
        origin: 'document',
        isPublic: false,
      }),
    )
    const accounts = await company.owner.call(ledgerApi.accounts)
    await company.owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-01',
        accountId: accounts.find((a) => a.code === '6140')?.id as string,
        grossFils: 1_000,
        paidFrom: 'bank',
        branchId: company.branchId,
        fileId,
      },
    })
    const open = async (client: Client) =>
      (
        await t.app.http.inject({
          url: `/api/files/${fileId}`,
          headers: { authorization: `Bearer ${client.token}` },
        })
      ).statusCode
    expect(await open(await t.person(company, 'waiter'))).toBe(404)
    expect(await open(await t.person(company, 'accountant'))).toBe(200)
  })
})

describe('what people and photos bring, from the real payroll', () => {
  it('books advances, the pension share, fines, tips and a leaver where each belongs', async () => {
    t.clock.set('2027-03-10T08:00:00Z')
    const company = await registered()
    const owner = company.owner
    await owner.call(peopleApi.savePayrollSettings, {
      body: {
        serviceChargeShareBp: 0,
        tipsThroughPayroll: true,
        shareBy: 'equal',
        pensionUaeEmployeeBp: 500,
        pensionUaeEmployerBp: 1_250,
      },
    })
    const hire = async (name: string, startDate: string, more: object = {}) => {
      const id = ids()
      await owner.call(peopleApi.saveStaff, {
        params: { id },
        body: {
          name,
          job: 'waiter',
          homeBranchId: company.branchId,
          branchIds: [company.branchId],
          startDate,
          ...more,
        },
      })
      await owner.call(peopleApi.addPay, {
        params: { id },
        body: { fromDate: startDate, basicFils: 600_000, housingFils: 100_000 },
      })
      return id
    }
    const leaver = await hire('Ravi', '2023-12-01')
    const waiter = await t.person(company, 'waiter', { name: 'Sara', pin: '2468' })
    const sara = await hire('Sara', '2025-01-01', { nationality: 'uae', userId: waiter.userId })
    await owner.call(peopleApi.giveAdvance, {
      body: { staffId: sara, amountFils: 40_000, paidOn: '2027-03-05', months: 1 },
    })
    await owner.call(peopleApi.addAdjustment, {
      body: { staffId: sara, month: '2027-03', kind: 'penalty', amountFils: 5_000, note: 'late' },
    })
    await owner.call(peopleApi.endEmployment, {
      params: { id: leaver },
      body: { lastDay: '2027-03-31', reason: 'resigned' },
    })
    // Sara worked the day a guest left a tip.
    const till = await onTill(company, waiter.userId)
    await till.call(peopleApi.clock, { body: { kind: 'in' } })
    t.clock.advance({ hours: 4 })
    await till.call(peopleApi.clock, { body: { kind: 'out' } })
    const invoice = await sell(company, 10_500)
    await emit(company, 'payments.captured', {
      paymentId: invoice.payments[0]?.paymentId as string,
      purpose: 'check',
      referenceId: ids(),
      method: 'card',
      amountFils: 10_500,
      tipFils: 500,
      guestId: null,
      staffId: null,
      shiftId: null,
      businessDay: invoice.businessDay,
    })
    await t.drainEvents()
    expect((await balance(company)).of('2400')).toBe(-500)

    t.clock.set('2027-04-01T08:00:00Z')
    const draft = await owner.call(peopleApi.preparePayroll, { body: { month: '2027-03' } })
    const taken = (kind: string) =>
      draft.lines
        .flatMap((l) => l.deductions)
        .filter((i) => i.kind === kind)
        .reduce((sum, i) => sum + i.amountFils, 0)
    expect([taken('advance'), taken('penalty')]).toEqual([40_000, 5_000])
    expect(taken('pension')).toBeGreaterThan(0)
    expect(draft.gratuityFils).toBeLessThan(0)
    await owner.call(peopleApi.approvePayroll, { params: { id: draft.id }, body: { netFils: draft.netFils } })
    await t.drainEvents()

    const books = await balance(company)
    expect(books.of('2400')).toBe(0)
    expect(books.of('1300')).toBe(0)
    expect(books.of('2120')).toBe(-(draft.employerPensionFils + taken('pension')))
    expect(books.of('6000')).toBe(draft.grossFils - 500 - 5_000)
    expect(books.of('6010')).toBe(draft.gratuityFils)
    expect(books.of('2100')).toBe(-draft.netFils)

    await owner.call(peopleApi.markPaid, { params: { id: draft.id }, body: { paidOn: '2027-04-01' } })
    await t.drainEvents()
    expect((await balance(company)).of('2100')).toBe(0)
  })
})

async function onTill(company: TestCompany, userId: string) {
  const { pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name: 'Clock tablet', kind: 'till' },
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  const login = await new Client(t.app, { deviceToken }).call(identityApi.pinLogin, {
    body: { userId, pin: '2468' },
  })
  return new Client(t.app, { token: login.token, branchId: company.branchId })
}

describe('a company that is not registered for VAT', () => {
  it('books the whole of what it pays as cost', async () => {
    const company = await t.company()
    const accounts = await company.owner.call(ledgerApi.accounts)
    const expense = await company.owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-01',
        accountId: accounts.find((a) => a.code === '6140')?.id as string,
        grossFils: 10_500,
        vatFils: 500,
        paidFrom: 'bank',
        branchId: company.branchId,
      },
    })
    expect(expense.vatFils).toBe(0)
    await emit(company, 'purchasing.bill_posted', bill(21_000))
    await emit(company, 'payments.settled', {
      settlementId: ids(),
      provider: 'card machine',
      date: '2027-01-01',
      grossFils: 100_000,
      feeFils: 2_000,
      feeVatFils: 100,
      netFils: 97_900,
      paymentIds: [],
    })
    await t.drainEvents()
    const books = await balance(company)
    expect(books.of('1500')).toBe(0)
    expect(books.of('6140')).toBe(10_500)
    const recorded = await t.as(company, async (ctx) =>
      (
        await ctx.tx
          .selectFrom('platform.event')
          .select('payload')
          .where('type', '=', 'ledger.expense_recorded')
          .execute()
      ).map((e) => e.payload),
    )
    expect(recorded).toMatchObject([{ netFils: 10_500, vatFils: 0 }])
    const expenses = books.s.trialBalance.filter((r) => r.code.startsWith('6'))
    // The expense, the bill and the card fee, each with its VAT.
    expect(expenses.reduce((sum, r) => sum + r.debitFils - r.creditFils, 0)).toBe(10_500 + 21_000 + 2_100)
  })
})

describe('closing the books while something is being written', () => {
  const entry = async (ctx: Parameters<Parameters<TestApp['as']>[1]>[0], key: string) => {
    const accounts = await accountIds(ctx)
    return writeEntry(ctx, {
      sourceType: 'test',
      sourceKey: key,
      date: '2027-01-05',
      memoKey: 'manual',
      lines: [
        { accountId: accounts.bank, fils: 100 },
        { accountId: accounts.owner_capital, fils: -100 },
      ],
    })
  }
  const pause = () => new Promise((resolve) => setTimeout(resolve, 300))

  it('makes the closing wait for the writer, and the writer for the closing', async () => {
    const company = await registered()
    await company.owner.call(ledgerApi.accounts)
    const order: string[] = []
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const writer = t
      .as(company, async (ctx) => {
        await entry(ctx, 'first')
        await held
      })
      .then(() => order.push('written'))
    await pause()
    const closing = t
      .as(company, (ctx) => closePeriod(ctx, '2027-01-31', '2027-02-02'))
      .then(() => order.push('closed'))
    await pause()
    expect(order).toEqual([])
    release()
    await Promise.all([writer, closing])
    expect(order).toEqual(['written', 'closed'])

    let finish = () => {}
    const open = new Promise<void>((resolve) => {
      finish = resolve
    })
    const second = t.as(company, async (ctx) => {
      await closePeriod(ctx, '2027-02-28', '2027-03-02')
      await open
    })
    await pause()
    const late = t.as(company, (ctx) => entry(ctx, 'late'))
    await pause()
    finish()
    await second
    await late
    const { rows } = await t.as(company, (ctx) =>
      sql<{ date: string }>`select date::text from ledger.entry where source_key = 'late'`.execute(ctx.tx),
    )
    expect(rows).toEqual([{ date: '2027-03-01' }])
  })
})

describe('the same undo twice at once', () => {
  it('books one reversal and tells the other it is done', async () => {
    const company = await registered()
    const accounts = await company.owner.call(ledgerApi.accounts)
    const expense = await company.owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-01',
        accountId: accounts.find((a) => a.code === '6140')?.id as string,
        grossFils: 1_000,
        paidFrom: 'bank',
        branchId: company.branchId,
      },
    })
    const entry = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('ledger.expense')
        .select('entryId')
        .where('id', '=', expense.id)
        .executeTakeFirstOrThrow(),
    )
    const undo = () => t.as(company, (ctx) => reverse(ctx, entry.entryId, '2027-01-02'))
    const both = await Promise.allSettled([undo(), undo()])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(both.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'already_reversed' } })
  })
})

describe('budget against actual', () => {
  const rows = async (company: TestCompany, month: string, branchId?: string) =>
    Object.fromEntries(
      (
        await company.owner.call(ledgerApi.budget, { query: { month, ...(branchId ? { branchId } : {}) } })
      ).map((r) => [r.group, { budget: r.budgetFils, actual: r.actualFils }]),
    )

  it('sets each plan beside what the books hold for that month and branch', async () => {
    // Earlier tests in this file move the clock: this one is about January.
    t.clock.set('2027-01-15T08:00:00Z')
    const company = await registered()
    await sell(company, 10_500)
    await t.drainEvents()
    // Nothing planned yet: the actual figures show all the same, and no budget is made up.
    expect((await rows(company, '2027-01')).sales).toEqual({ budget: null, actual: 10_000 })

    await company.owner.call(ledgerApi.saveBudget, {
      body: {
        month: '2027-01',
        branchId: null,
        rows: [
          { group: 'sales', amountFils: 500_000 },
          { group: 'food', amountFils: 150_000 },
        ],
      },
    })
    await company.owner.call(ledgerApi.saveBudget, {
      body: { month: '2027-01', branchId: company.branchId, rows: [{ group: 'sales', amountFils: 200_000 }] },
    })
    expect(await rows(company, '2027-01')).toMatchObject({
      sales: { budget: 500_000, actual: 10_000 },
      food: { budget: 150_000, actual: 0 },
      staff: { budget: null },
    })
    // The branch has its own plan, and another month has none.
    expect((await rows(company, '2027-01', company.branchId)).sales).toEqual({
      budget: 200_000,
      actual: 10_000,
    })
    expect((await rows(company, '2027-02')).sales).toEqual({ budget: null, actual: 0 })

    // Saving again replaces the plan, and an empty amount takes it away.
    await company.owner.call(ledgerApi.saveBudget, {
      body: {
        month: '2027-01',
        branchId: null,
        rows: [
          { group: 'sales', amountFils: 400_000 },
          { group: 'food', amountFils: null },
        ],
      },
    })
    expect(await rows(company, '2027-01')).toMatchObject({
      sales: { budget: 400_000 },
      food: { budget: null },
    })
  })
})
