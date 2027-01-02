import { identityApi, ledgerApi, purchasingApi, stockApi, taxApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

/** A supplier's rebate, followed into the books and the VAT return: by credit note and in money. */

let t: TestApp
let company: TestCompany
const supplierId = newId()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await company.owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Drinks House', trn: '100123456700003' },
  })
})
afterAll(() => t.close())

const books = async () => {
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-12-31' },
  })
  return Object.fromEntries(trialBalance.map((a) => [a.name, a.debitFils - a.creditFils]))
}

it('lowers the cost of sales, takes it off what is owed or puts it in the bank, and gives the VAT back', async () => {
  await company.owner.call(purchasingApi.addRebate, {
    body: { supplierId, rateBp: 1_000, fromDate: '2027-01-01', minPurchasesFils: 0 },
  })
  const tonic = newId()
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: tonic },
    body: { name: 'Tonic', category: 'drinks', baseUnit: 'pc', storage: 'ambient' },
  })
  await company.owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number: 'D-1',
      date: '2027-01-01',
      receiveNow: true,
      lines: [
        {
          account: 'stock',
          description: 'Tonic',
          ingredientId: tonic,
          qty: 24_000,
          netFils: 100_000,
          vatFils: 5_000,
        },
      ],
    },
  })
  const [rebate] = await company.owner.call(purchasingApi.rebates)
  const receive = (how: 'credit_note' | 'money', netFils: number, vatFils: number) =>
    company.owner.call(purchasingApi.receiveRebate, {
      params: { id: rebate?.id ?? '' },
      body: { date: '2027-01-01', netFils, vatFils, how },
    })
  await receive('credit_note', 6_000, 300)
  await receive('money', 4_000, 200)
  await t.drainEvents()

  const b = await books()
  expect(b['Rebates from suppliers']).toBe(-10_000)
  expect(b['Owed to suppliers']).toBe(-(105_000 - 6_300))
  expect(b.Bank).toBe(4_200)
  expect(b['VAT to claim back']).toBe(5_000 - 500)
  const vat = await company.owner.call(taxApi.vatReturn, { query: { from: '2027-01-01', to: '2027-03-31' } })
  expect(vat.boxes.find((x) => x.box === '9')).toMatchObject({ amountFils: 90_000, vatFils: 4_500 })
})
