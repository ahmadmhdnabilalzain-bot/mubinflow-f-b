import { ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('questions about entries', () => {
  it('about the company’s own entries are not shown to somebody of one branch', async () => {
    t.clock.set('2027-03-10T06:00:00Z')
    const company = await t.company()
    await t.drainEvents()
    const accounts = await company.owner.call(ledgerApi.accounts)
    await company.owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-03-01',
        accountId: accounts.find((a) => a.code === '6100')?.id ?? '',
        grossFils: 500_000,
        paidFrom: 'bank',
        branchId: null,
      },
    })
    const { items } = await company.owner.call(ledgerApi.journal, { query: {} })
    await company.owner.call(ledgerApi.askAboutEntry, {
      params: { id: items[0]?.id ?? '' },
      body: { question: 'What is this?' },
    })
    expect((await company.owner.call(ledgerApi.entryQuestions)).items).toHaveLength(1)
    const manager = await t.person(company, 'manager', { branchId: company.branchId })
    expect((await manager.call(ledgerApi.entryQuestions)).items).toEqual([])
  })
})
