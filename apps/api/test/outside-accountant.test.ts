import * as contracts from '@mubinflow/contracts'
import { identityApi, ledgerApi, permissionsOf, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** An accountant who works for several venues: reads, takes files away, asks. Changes nothing. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('has no way to change anything except to ask a question', () => {
  const held = new Set<string>(permissionsOf('outside_accountant'))
  const writes = Object.entries(contracts)
    .filter(([name]) => name.endsWith('Api'))
    .flatMap(([, api]) => Object.entries(api as Record<string, { method: string; access: string }>))
    .filter(([, e]) => e.method !== 'GET' && held.has(e.access))
    .map(([name]) => name)
    .sort()
  // Marking an invoice as printed only counts the copy.
  expect(writes).toEqual(['askAboutEntry', 'markPrinted'])
})

it('reads the books, downloads them, asks about an entry and is answered by the owner', async () => {
  const company = await t.company()
  const accounts = await company.owner.call(ledgerApi.accounts)
  const account = (code: string) => accounts.find((a) => a.code === code)?.id ?? ''
  await company.owner.call(ledgerApi.postJournal, {
    body: {
      date: '2027-01-01',
      branchId: null,
      note: 'Paid the sign maker',
      lines: [
        { accountId: account('6130'), debitFils: 5_000, creditFils: 0 },
        { accountId: account('1010'), debitFils: 0, creditFils: 5_000 },
      ],
    },
  })
  const outside = await t.person(company, 'outside_accountant', { name: 'Noor' })
  const entry = (await outside.call(ledgerApi.journal)).items[0]
  await outside.call(ledgerApi.statements, { query: { from: '2027-01-01', to: '2027-01-31' } })
  await outside.call(ledgerApi.exportJournal, {
    query: { from: '2027-01-01', to: '2027-01-31', format: 'xero' },
  })
  await outside.call(taxApi.auditFile, { query: { from: '2027-01-01', to: '2027-01-31' } })
  await expect(
    outside.call(ledgerApi.reverseEntry, { params: { id: entry?.id ?? '' }, body: { date: '2027-01-01' } }),
  ).rejects.toMatchObject({ status: 403 })
  await expect(
    outside.call(ledgerApi.closePeriod, { body: { through: '2026-12-31' } }),
  ).rejects.toMatchObject({ status: 403 })

  await outside.call(ledgerApi.askAboutEntry, {
    params: { id: entry?.id ?? '' },
    body: { question: 'Is there an invoice for this?' },
  })
  const { items } = await company.owner.call(identityApi.listNotifications, { query: {} })
  expect(items.map((n) => n.kind)).toContain('ledger.question_asked')
  const [asked] = (await company.owner.call(ledgerApi.entryQuestions)).items
  expect(asked).toMatchObject({
    entryId: entry?.id,
    entry: { note: 'Paid the sign maker', totalFils: 5_000 },
    question: 'Is there an invoice for this?',
    askedBy: 'Noor',
    answers: [],
  })
  await company.owner.call(ledgerApi.answerQuestion, {
    params: { id: asked?.id ?? '' },
    body: { answer: 'Yes, I will attach it.' },
  })
  expect((await outside.call(ledgerApi.entryQuestions)).items[0]?.answers).toMatchObject([
    { answer: 'Yes, I will attach it.' },
  ])
})

it('signs in once for two venues with the same email and password, and chooses which', async () => {
  const email = `books-${Date.now()}@example.com`
  const password = 'correct horse battery'
  for (const name of ['Palm', 'Creek']) {
    const company = await t.company({ name })
    await company.owner.call(identityApi.createUser, {
      body: {
        name: 'Noor',
        email,
        password,
        roles: [{ branchId: null, builtinRole: 'outside_accountant', roleId: null }],
      },
    })
  }
  const answer = await t.anonymous().call(identityApi.login, { body: { email, password } })
  expect(answer).toMatchObject({ next: 'choose_company' })
  expect(answer.next === 'choose_company' && answer.companies).toHaveLength(2)
})
