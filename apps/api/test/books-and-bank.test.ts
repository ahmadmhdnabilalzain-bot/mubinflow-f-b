import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** What the bank says and what the books say, and where they part. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function ready() {
  const company = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const accounts = await company.owner.call(ledgerApi.accounts)
  const spend = (grossFils: number) =>
    company.owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-01',
        accountId: accounts.find((a) => a.key === 'cleaning')?.id ?? '',
        grossFils,
        paidFrom: 'bank',
        branchId: company.branchId,
      },
    })
  return { ...company, accounts, spend }
}

it('says that a cancelled expense was matched to the statement, and opens the match when told to', async () => {
  const { owner, spend } = await ready()
  const expense = await spend(4_200)
  await spend(900)
  await owner.call(ledgerApi.importBank, {
    body: { rows: [{ date: '2027-01-01', description: 'Cleaner', amountFils: -4_200 }] },
  })
  const line = (await owner.call(ledgerApi.bank)).lines[0]
  const target = line?.suggestions.find((s) => s.kind === 'entry')?.id ?? ''
  await owner.call(ledgerApi.matchBankLine, {
    params: { id: line?.id ?? '' },
    body: { kind: 'entry', targetId: target },
  })

  // In the books and not at the bank: the one nobody matched, by name and amount.
  expect((await owner.call(ledgerApi.bank)).notOnStatement).toMatchObject([
    { date: '2027-01-01', amountFils: -900 },
  ])
  const listed = await owner.call(ledgerApi.listExpenses, { query: {} })
  expect(listed.find((e) => e.id === expense.id)?.bankMatched).toBe(true)
  await expect(owner.call(ledgerApi.cancelExpense, { params: { id: expense.id } })).rejects.toMatchObject({
    code: 'expense_matched',
  })
  await owner.call(ledgerApi.cancelExpense, { params: { id: expense.id }, body: { unmatch: true } })
  expect((await owner.call(ledgerApi.bank)).lines[0]?.matched).toBe(false)
})

it('has an account for costs that are owed before their bill comes', async () => {
  const { accounts } = await ready()
  expect(accounts.find((a) => a.key === 'accruals')).toMatchObject({ code: '2030', type: 'liability' })
})
