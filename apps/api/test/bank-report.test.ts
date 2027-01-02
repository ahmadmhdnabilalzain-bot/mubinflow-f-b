import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** The paper for a bank: twelve months of income, profit and money, from the books. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('gives each of the last twelve full months, and adds up to the statements', async () => {
  t.clock.set('2027-03-05T08:00:00Z')
  const { owner, branchId } = await t.company()
  await owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const accounts = await owner.call(ledgerApi.accounts)
  const spend = (date: string, grossFils: number) =>
    owner.call(ledgerApi.addExpense, {
      body: {
        date,
        accountId: accounts.find((a) => a.key === 'cleaning')?.id ?? '',
        grossFils,
        paidFrom: 'bank',
        branchId,
      },
    })
  await spend('2027-01-15', 3_000)
  await spend('2027-02-10', 5_000)
  await spend('2027-03-01', 9_000)

  const report = await owner.call(ledgerApi.bankReport)
  expect(report.months).toHaveLength(12)
  expect(report.months[0]?.month).toBe('2026-03')
  // The running month is not a full one and stays out.
  expect(report.months.at(-1)).toEqual({
    month: '2027-02',
    incomeFils: 0,
    costFils: 5_000,
    moneyFils: -8_000,
  })
  expect(report.months.at(-2)).toMatchObject({ month: '2027-01', costFils: 3_000 })
  expect(report.from).toBe('2026-03-01')
  expect(report.to).toBe('2027-02-28')
  const whole = await owner.call(ledgerApi.statements, { query: { from: report.from, to: report.to } })
  expect(report.months.reduce((s, m) => s + m.incomeFils - m.costFils, 0)).toBe(whole.profitFils)
})
