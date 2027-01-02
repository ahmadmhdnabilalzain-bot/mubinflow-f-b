import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** A year's insurance paid today by transfer is a bank payment. No cheque was written. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('books a cost paid from the bank as a payment, and lists no cheque for it', async () => {
  const { owner, branchId } = await t.company()
  await owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const accounts = await owner.call(ledgerApi.accounts)
  await owner.call(ledgerApi.addRecurring, {
    body: {
      name: 'Insurance 2027',
      accountId: accounts.find((a) => a.key === 'licences')?.id ?? '',
      branchId,
      totalFils: 1_260_000,
      vatFils: 60_000,
      startsOn: '2027-01-01',
      months: 12,
      paidNow: true,
    },
  })
  await t.drainEvents()

  expect(await owner.call(ledgerApi.listCheques)).toEqual([])
  const journal = await owner.call(ledgerApi.journal, { query: { limit: 50 } })
  expect(journal.items.map((e) => e.memoKey)).toContain('recurring_paid')
  expect(journal.items.map((e) => e.memoKey).filter((k) => k.startsWith('cheque'))).toEqual([])
  const { trialBalance } = await owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-12-31' },
  })
  const of = (code: string) =>
    trialBalance.filter((r) => r.code === code).reduce((s, r) => s + r.debitFils - r.creditFils, 0)
  expect([of('1100'), of('1500'), of('1600') + of('6120')]).toEqual([-1_260_000, 60_000, 1_200_000])
})
