import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('month end', () => {
  it('names what is missing, lets the month be closed once it is over, and then says it is closed', async () => {
    const company = await t.company()
    const me = await company.owner.call(identityApi.me)
    const accounts = await company.owner.call(ledgerApi.accounts)
    const account = (code: string) => accounts.find((a) => a.code === code)?.id as string
    await company.owner.call(ledgerApi.importBank, {
      body: { rows: [{ date: '2027-01-01', description: 'Charges', amountFils: -500 }] },
    })
    await company.owner.call(ledgerApi.postJournal, {
      body: {
        date: '2027-01-01',
        branchId: null,
        note: 'Cash taken from a till',
        lines: [
          { accountId: account('1260'), debitFils: 2_000, creditFils: 0 },
          { accountId: account('1010'), debitFils: 0, creditFils: 2_000 },
        ],
      },
    })
    await company.owner.call(ledgerApi.addLoan, {
      body: {
        lender: 'Creek Bank',
        takenOn: '2027-01-01',
        principalFils: 120_000,
        rateBp: 0,
        months: 12,
        firstDue: '2027-01-15',
      },
    })
    const early = await company.owner.call(ledgerApi.monthEnd, { query: { month: '2027-01' } })
    expect(early.canClose).toBe(false)
    const missing = (list: typeof early) => list.steps.filter((s) => !s.done).map((s) => s.key)
    expect(missing(early)).toEqual(['over', 'accruals', 'cash_explained', 'bank_matched', 'loans_paid'])
    expect(early.steps.find((s) => s.key === 'bank_matched')).toMatchObject({ count: 1, amountFils: -500 })

    t.clock.set('2027-02-02T08:00:00Z')
    const login = await t.anonymous().call(identityApi.login, {
      body: { email: me.user.email as string, password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const owner = new Client(t.app, { token: login.token, branchId: company.branchId })
    // Over, and still not ready: the question about costs not billed yet waits for an answer.
    expect((await owner.call(ledgerApi.monthEnd, { query: { month: '2027-01' } })).canClose).toBe(false)
    await owner.call(ledgerApi.answerAccruals, { body: { month: '2027-01', branchId: null, items: [] } })
    const due = await owner.call(ledgerApi.monthEnd, { query: { month: '2027-01' } })
    expect(due.canClose).toBe(true)
    await owner.call(ledgerApi.closePeriod, { body: { through: due.to } })
    const closed = await owner.call(ledgerApi.monthEnd, { query: { month: '2027-01' } })
    expect(closed).toMatchObject({ closed: true, canClose: false, closedThrough: '2027-01-31' })
  })
})

describe('costs used and not billed yet', () => {
  it('are asked about before a month is ready, and booked with their reversal in the next month', async () => {
    const company = await t.company()
    const accounts = await company.owner.call(ledgerApi.accounts)
    const id = (key: string) => accounts.find((a) => a.key === key)?.id ?? ''
    const step = async (month: string) =>
      (await company.owner.call(ledgerApi.monthEnd, { query: { month } })).steps.find(
        (s) => s.key === 'accruals',
      )
    expect(await step('2026-12')).toMatchObject({ done: false })
    expect((await company.owner.call(ledgerApi.monthEnd, { query: { month: '2026-12' } })).canClose).toBe(
      false,
    )

    await company.owner.call(ledgerApi.answerAccruals, {
      body: {
        month: '2026-12',
        branchId: null,
        items: [
          { accountId: id('rent'), amountFils: 500_000, note: 'Rent for December' },
          { accountId: id('utilities'), amountFils: 80_000, note: 'DEWA, December' },
        ],
      },
    })
    expect(await step('2026-12')).toMatchObject({ done: true, amountFils: 580_000 })
    expect((await company.owner.call(ledgerApi.monthEnd, { query: { month: '2026-12' } })).canClose).toBe(
      true,
    )
    const owed = async (from: string, to: string) => {
      const s = await company.owner.call(ledgerApi.statements, { query: { from, to } })
      return (code: string) =>
        s.trialBalance.filter((r) => r.code === code).reduce((n, r) => n + r.debitFils - r.creditFils, 0)
    }
    // Owed at the end of the month, gone on the first of the next, where the bill will be recorded.
    const december = await owed('2026-12-01', '2026-12-31')
    expect([december('2030'), december('6100')]).toEqual([-580_000, 500_000])
    expect((await owed('2026-12-01', '2027-01-01'))('2030')).toBe(0)

    // "Nothing" is an answer too, and it is of that month alone.
    expect(await step('2026-11')).toMatchObject({ done: false })
    await company.owner.call(ledgerApi.answerAccruals, {
      body: { month: '2026-11', branchId: null, items: [] },
    })
    expect(await step('2026-11')).toMatchObject({ done: true, amountFils: 0 })
  })
})

describe('costs not billed yet, sent twice or booked wrongly', () => {
  it('books them once however often they are sent, and can be taken back in full and answered again', async () => {
    const company = await t.company()
    const accounts = await company.owner.call(ledgerApi.accounts)
    const rent = accounts.find((a) => a.key === 'rent')?.id ?? ''
    const book = (amountFils: number) =>
      company.owner.call(ledgerApi.answerAccruals, {
        body: {
          month: '2026-12',
          branchId: company.branchId,
          items: [{ accountId: rent, amountFils, note: 'Rent for December' }],
        },
      })
    const books = async (from: string, to: string) => {
      const s = await company.owner.call(ledgerApi.statements, { query: { from, to } })
      return (code: string) =>
        s.trialBalance.filter((r) => r.code === code).reduce((n, r) => n + r.debitFils - r.creditFils, 0)
    }
    const december = async () => {
      const of = await books('2026-12-01', '2026-12-31')
      return [of('6100'), of('2030')]
    }
    const step = async () =>
      (await company.owner.call(ledgerApi.monthEnd, { query: { month: '2026-12' } })).steps.find(
        (s) => s.key === 'accruals',
      )

    // The answer gets lost and the button is pressed again, also twice in the same instant.
    const [first, second] = await Promise.all([book(416_667), book(416_667)])
    const third = await book(416_667)
    expect([second, third]).toEqual([first, first])
    expect(await december()).toEqual([416_667, -416_667])
    expect(await step()).toMatchObject({ done: true, amountFils: 416_667 })

    await company.owner.call(ledgerApi.takeBackAccruals, { body: { month: '2026-12' } })
    await company.owner.call(ledgerApi.takeBackAccruals, { body: { month: '2026-12' } })
    expect(await december()).toEqual([0, 0])
    // The first day of the next month, where it had been taken out again, holds nothing of it either.
    const january = await books('2027-01-01', '2027-01-31')
    expect([january('6100'), january('2030')]).toEqual([0, 0])
    expect(await step()).toMatchObject({ done: false, amountFils: 0 })
    // None of what the taking back wrote can itself be reversed into a second booking.
    const { items } = await company.owner.call(ledgerApi.journal)
    expect(items.filter((e) => !e.reversed && !e.reversesId)).toEqual([])

    await book(400_000)
    expect(await december()).toEqual([400_000, -400_000])
  })
})
