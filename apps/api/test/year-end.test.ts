import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

/** A new financial year starts at nothing, and what the earlier ones earned is carried as one figure. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

/** A business on 5 January 2027 that paid rent in each of the two years. */
async function twoYears() {
  t.clock.set('2027-01-05T08:00:00Z')
  const company: TestCompany = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const accounts = await company.owner.call(ledgerApi.accounts)
  const id = (key: string) => accounts.find((a) => a.key === key)?.id ?? ''
  const rent = (date: string, grossFils: number) =>
    company.owner.call(ledgerApi.addExpense, {
      body: { date, accountId: id('rent'), grossFils, paidFrom: 'bank', branchId: company.branchId },
    })
  await rent('2026-12-01', 40_000)
  await rent('2027-01-02', 10_000)
  return { ...company, id }
}

const books = async (company: TestCompany, from: string, to: string) => {
  const s = await company.owner.call(ledgerApi.statements, { query: { from, to } })
  const of = (code: string) =>
    s.trialBalance.filter((r) => r.code === code).reduce((sum, r) => sum + r.debitFils - r.creditFils, 0)
  const net = s.balanceSheet.reduce((sum, r) => sum + (r.type === 'asset' ? r.amountFils : -r.amountFils), 0)
  expect(s.trialBalance.reduce((sum, r) => sum + r.debitFils - r.creditFils, 0)).toBe(0)
  // What is owned less what is owed is the capital, the earlier years and this year.
  expect(net).toBe(s.earningsFils)
  return { ...s, of }
}

describe('a new financial year', () => {
  it('starts at nothing, with what the earlier years earned kept in one account', async () => {
    const company = await twoYears()
    const next = await books(company, '2027-01-01', '2027-01-05')
    expect(next.of('6100')).toBe(10_000)
    expect(next.of('3100')).toBe(40_000)
    expect(next.earningsFils).toBe(-10_000)
    expect(next.profitFils).toBe(-10_000)
    const before = await books(company, '2026-01-01', '2026-12-31')
    expect([before.of('6100'), before.of('3100'), before.earningsFils]).toEqual([40_000, 0, -40_000])
  })

  it('starts where the company says its year ends, not always on 1 January', async () => {
    const company = await twoYears()
    await company.owner.call(ledgerApi.saveSettings, {
      body: { minimumCashFils: 0, vatPeriodMonths: 3, vatFirstMonth: 1, yearEndMonth: 11 },
    })
    // The year from December 2026 holds both payments.
    const now = await books(company, '2027-01-01', '2027-01-05')
    expect([now.of('6100'), now.of('3100')]).toEqual([50_000, 0])
    // Saving the other money settings leaves the year end as it was.
    await company.owner.call(ledgerApi.saveSettings, {
      body: { minimumCashFils: 100, vatPeriodMonths: 3, vatFirstMonth: 1 },
    })
    expect(await company.owner.call(ledgerApi.settings)).toMatchObject({ yearEndMonth: 11 })
  })

  it('is closed, corrected by someone with the right, opened again, and fixed once filed', async () => {
    const company = await twoYears()
    // The latest comes first; the one being closed is the year before it.
    const years = async () => (await company.owner.call(ledgerApi.years)).filter((y) => y.to === '2026-12-31')
    expect((await years())[0]).toMatchObject({
      from: '2026-01-01',
      to: '2026-12-31',
      state: 'open',
      resultFils: -40_000,
      closing: [{ code: '6100', debitFils: 0, creditFils: 40_000 }],
    })
    await company.owner.call(ledgerApi.closeYear, { body: { yearEnd: '2026-12-31' } })
    expect((await years())[0]?.state).toBe('closed')

    const correct = (intoClosedYear: boolean) =>
      company.owner.call(ledgerApi.postJournal, {
        body: {
          date: '2026-12-31',
          branchId: company.branchId,
          note: 'Rent for December, found late',
          intoClosedYear,
          lines: [
            { accountId: company.id('rent'), debitFils: 5_000, creditFils: 0 },
            { accountId: company.id('bank'), debitFils: 0, creditFils: 5_000 },
          ],
        },
      })
    await expect(correct(false)).rejects.toMatchObject({ code: 'period_closed' })
    await correct(true)
    // The carried result follows by itself.
    expect((await books(company, '2027-01-01', '2027-01-05')).of('3100')).toBe(45_000)
    // The closed year still shows what it was closed with, and beside it what the books have today.
    expect((await years())[0]).toMatchObject({ resultFils: -40_000, nowResultFils: -45_000 })

    await company.owner.call(ledgerApi.reopenYear, { body: { yearEnd: '2026-12-31' } })
    expect((await years())[0]?.state).toBe('open')
    await correct(false)
    await company.owner.call(ledgerApi.closeYear, { body: { yearEnd: '2026-12-31' } })
    await company.owner.call(ledgerApi.fileYear, { body: { yearEnd: '2026-12-31' } })
    expect((await years())[0]?.state).toBe('filed')
    await expect(
      company.owner.call(ledgerApi.reopenYear, { body: { yearEnd: '2026-12-31' } }),
    ).rejects.toMatchObject({ code: 'year_filed' })
    await expect(correct(true)).rejects.toMatchObject({ code: 'year_filed' })
  })

  it('cannot be closed before it is over', async () => {
    const company = await twoYears()
    await expect(
      company.owner.call(ledgerApi.closeYear, { body: { yearEnd: '2027-12-31' } }),
    ).rejects.toMatchObject({ code: 'period_open' })
  })
})

describe('a closed year', () => {
  it('keeps the figures it was closed with, and lists what changed afterwards, by whom and when', async () => {
    const company = await twoYears()
    const of2026 = async () => {
      const found = (await company.owner.call(ledgerApi.years)).find((y) => y.to === '2026-12-31')
      if (!found) expect.fail('no such year')
      return found
    }
    await company.owner.call(ledgerApi.closeYear, { body: { yearEnd: '2026-12-31' } })
    expect((await of2026()).changes).toEqual([])
    t.clock.set('2027-01-06T08:00:00Z')
    await company.owner.call(ledgerApi.postJournal, {
      body: {
        date: '2026-12-31',
        branchId: company.branchId,
        note: 'Rent for December, found late',
        intoClosedYear: true,
        lines: [
          { accountId: company.id('rent'), debitFils: 5_000, creditFils: 0 },
          { accountId: company.id('bank'), debitFils: 0, creditFils: 5_000 },
        ],
      },
    })
    await company.owner.call(ledgerApi.fileYear, { body: { yearEnd: '2026-12-31' } })
    const year = await of2026()
    // What was closed stays as it was; what it comes to now is said beside it.
    expect([year.resultFils, year.nowResultFils]).toEqual([-45_000, -45_000])
    expect(year.changes).toMatchObject([
      {
        date: '2026-12-31',
        note: 'Rent for December, found late',
        totalFils: 5_000,
        postedAt: '2027-01-06T08:00:00.000Z',
      },
    ])
    expect(year.changes[0]?.by).toBeTruthy()
  })
})
