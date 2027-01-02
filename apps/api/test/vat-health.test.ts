import { identityApi, ledgerApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** What an auditor would ask about, found while it can still be put right. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('names VAT claimed without the paper, and a return whose day is near', async () => {
  const { owner, branchId } = await t.company()
  await owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const health = async () =>
    Object.fromEntries((await owner.call(taxApi.vatHealth)).findings.map((f) => [f.code, f]))
  expect(await health()).toEqual({})

  const accounts = await owner.call(ledgerApi.accounts)
  await owner.call(ledgerApi.addExpense, {
    body: {
      date: '2026-12-20',
      accountId: accounts.find((a) => a.key === 'cleaning')?.id ?? '',
      grossFils: 10_500,
      vatFils: 500,
      paidFrom: 'bank',
      branchId,
    },
  })
  await t.drainEvents()
  expect(await health()).toMatchObject({ expense_without_paper: { count: 1, vatFils: 500 } })
})

it('says when the day of a return that has something in it is a week away', async () => {
  t.clock.set('2027-01-22T08:00:00Z')
  const { owner, branchId } = await t.company()
  await owner.call(identityApi.updateCompany, {
    body: { name: 'Dhow', legalName: 'Dhow LLC', trn: '100000000000013', language: 'en' },
  })
  const due = async () => (await owner.call(taxApi.vatHealth)).findings.find((f) => f.code === 'return_due')
  // Nothing to declare yet: nothing to chase.
  expect(await due()).toBeUndefined()
  const accounts = await owner.call(ledgerApi.accounts)
  await owner.call(ledgerApi.addExpense, {
    body: {
      date: '2026-12-20',
      accountId: accounts.find((a) => a.key === 'cleaning')?.id ?? '',
      grossFils: 10_500,
      vatFils: 500,
      paidFrom: 'bank',
      branchId,
    },
  })
  await t.drainEvents()
  expect(await due()).toMatchObject({ date: '2027-01-28' })
  await owner.call(taxApi.fileVatReturn, { body: { from: '2026-10-01', to: '2026-12-31' } })
  expect(await due()).toBeUndefined()
})
