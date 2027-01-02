import { type EventName, type EventPayload, identityApi, ledgerApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveFile } from '../../platform/files.ts'
import { feeProfile, issueCreditNote, issueInvoice } from '../tax/index.ts'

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
    expect(behind.map((l) => l.amountFils)).toEqual([3_000])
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
    expect(profit.periods).toHaveLength(3)
    await expect(manager.call(ledgerApi.profitNow)).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('paying suppliers', () => {
  it('never pays more than is open, also when two people pay together', async () => {
    const company = await t.company()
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
    const company = await t.company()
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

    await company.owner.call(ledgerApi.cancelExpense, { params: { id: expense.id } })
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
    const accounts = await company.owner.call(ledgerApi.accounts)
    await company.owner.call(ledgerApi.addRecurring, {
      body: {
        name: 'Oven',
        accountId: accounts.find((a) => a.code === '6900')?.id as string,
        branchId: company.branchId,
        totalFils: 1_260_000,
        vatFils: 60_000,
        startsOn: '2027-01-01',
        months: 60,
        asset: true,
      },
    })
    const books = await balance(company)
    expect(books.of('1700')).toBe(1_200_000)
    expect(books.of('1710')).toBe(-20_000)
    expect(books.of('6350')).toBe(20_000)
    expect(books.of('1500')).toBe(60_000)
    expect(books.of('1100')).toBe(-1_260_000)
    expect(await company.owner.call(ledgerApi.listRecurring)).toMatchObject([
      { name: 'Oven', monthlyFils: 20_000, nextPayment: null },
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
