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
    expect(missing(early)).toEqual(['over', 'cash_explained', 'bank_matched', 'loans_paid'])
    expect(early.steps.find((s) => s.key === 'bank_matched')).toMatchObject({ count: 1, amountFils: -500 })

    t.clock.set('2027-02-02T08:00:00Z')
    const login = await t.anonymous().call(identityApi.login, {
      body: { email: me.user.email as string, password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const owner = new Client(t.app, { token: login.token, branchId: company.branchId })
    const due = await owner.call(ledgerApi.monthEnd, { query: { month: '2027-01' } })
    expect(due.canClose).toBe(true)
    await owner.call(ledgerApi.closePeriod, { body: { through: due.to } })
    const closed = await owner.call(ledgerApi.monthEnd, { query: { month: '2027-01' } })
    expect(closed).toMatchObject({ closed: true, canClose: false, closedThrough: '2027-01-31' })
  })
})
