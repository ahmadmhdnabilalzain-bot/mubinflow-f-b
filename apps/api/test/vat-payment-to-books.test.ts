import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** The VAT of a return leaves the bank, once, and the books stop owing it. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const books = async (owner: Awaited<ReturnType<TestApp['company']>>['owner']) => {
  const { trialBalance } = await owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-12-31' },
  })
  return Object.fromEntries(trialBalance.map((a) => [a.name, a.debitFils - a.creditFils]))
}

it('takes what was collected and claimed off their accounts and moves the difference through the bank', async () => {
  const { owner } = await t.company()
  await owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const record = (amountFils: number, claimedFils: number) =>
    owner.call(ledgerApi.recordVatPayment, {
      body: { periodTo: '2026-12-31', date: '2027-01-01', amountFils, claimedFils },
    })
  await record(700, 300)
  const b = await books(owner)
  expect(b.Bank).toBe(-700)
  expect(b['VAT collected on sales']).toBe(1_000)
  expect(b['VAT to claim back']).toBe(-300)
  expect(await owner.call(ledgerApi.vatPayments)).toEqual([
    { entityId: null, periodTo: '2026-12-31', date: '2027-01-01', amountFils: 700 },
  ])
  await expect(record(700, 300)).rejects.toMatchObject({ code: 'vat_paid_already' })
})
