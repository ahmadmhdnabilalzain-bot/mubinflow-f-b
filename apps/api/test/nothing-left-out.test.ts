import { ledgerApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** Every list of the accounts says how many there are, and can give them all. No figure is added up from a page. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('says how many expenses, lines, questions and late entries there are beyond those shown', async () => {
  const company = await t.company()
  const owner = company.owner
  const accounts = await owner.call(ledgerApi.accounts)
  for (const amount of [100, 200, 300]) {
    await owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-01',
        accountId: accounts.find((a) => a.key === 'cleaning')?.id ?? '',
        grossFils: amount,
        paidFrom: 'bank',
        branchId: company.branchId,
      },
    })
  }
  const expenses = await owner.call(ledgerApi.listExpenses, { query: { limit: 2 } })
  expect([expenses.items.length, expenses.total]).toEqual([2, 3])
  expect((await owner.call(ledgerApi.listExpenses, { query: {} })).items).toHaveLength(3)

  const lines = await owner.call(ledgerApi.lines, {
    query: { from: '2027-01-01', to: '2027-01-31', group: 'other', limit: 2 },
  })
  expect([lines.items.length, lines.total]).toEqual([2, 3])

  const journal = await owner.call(ledgerApi.journal)
  for (const entry of journal.items.slice(0, 3)) {
    await owner.call(ledgerApi.askAboutEntry, { params: { id: entry.id }, body: { question: 'Why?' } })
  }
  const questions = await owner.call(ledgerApi.entryQuestions, { query: { limit: 2 } })
  expect([questions.items.length, questions.total]).toEqual([2, 3])
  expect(await owner.call(ledgerApi.lateEntries, { query: { limit: 1 } })).toEqual({ items: [], total: 0 })
  expect(await owner.call(taxApi.missingEInvoices, { query: {} })).toEqual({ items: [], total: 0 })
})

it('adds up what is on the statement and not in the books over every line, also those not shown', async () => {
  const company = await t.company()
  const rows = Array.from({ length: 1_005 }, (_, i) => ({
    date: '2027-01-01',
    description: `Charge ${i}`,
    amountFils: -100,
  }))
  await company.owner.call(ledgerApi.importBank, { body: { rows } })
  const bank = await company.owner.call(ledgerApi.bank, { query: {} })
  expect(bank.lines).toHaveLength(1_000)
  expect(bank.totalLines).toBe(1_005)
  expect(bank.notInBooksFils).toBe(-100_500)
  expect((await company.owner.call(ledgerApi.bank, { query: { limit: 100_000 } })).lines).toHaveLength(1_005)
})
