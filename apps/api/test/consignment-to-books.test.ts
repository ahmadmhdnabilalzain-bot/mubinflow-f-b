import { ledgerApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { matchStock } from '../src/modules/ledger/application/stock-worth.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

/** Goods left on consignment, used before they are billed, followed into the books. */

let t: TestApp
let company: TestCompany
const supplierId = newId()
const chicken = newId()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await company.owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Poultry' },
  })
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: chicken },
    body: { name: 'Chicken', category: 'poultry', baseUnit: 'g' },
  })
})
afterAll(() => t.close())

/** The nightly job, and then the books in fils: debits less credits. */
const nextMorning = async () => {
  t.clock.advance({ days: 1 })
  await t.as(company, matchStock)
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  const by = new Map(trialBalance.map((a) => [a.code, a.debitFils - a.creditFils]))
  return {
    stock: by.get('1400') ?? 0,
    unbilled: by.get('2015') ?? 0,
    owed: by.get('2000') ?? 0,
    waste: by.get('5100') ?? 0,
    changes: by.get('5130') ?? 0,
  }
}

it('owes for what was used until the bill comes, without counting it against the shelves', async () => {
  await company.owner.call(purchasingApi.receive, {
    body: {
      supplierId,
      lines: [
        {
          ingredientId: chicken,
          packName: '1 kg',
          packQty: 1_000_000,
          packs: 10_000,
          priceFils: 1_800,
          temperatureTenthC: 30,
          consigned: true,
        },
      ],
    },
  })
  await t.drainEvents()
  // Nothing used yet: nothing of ours, nothing owed.
  expect(await nextMorning()).toEqual({ stock: 0, unbilled: 0, owed: 0, waste: 0, changes: 0 })

  await company.owner.call(stockApi.recordUsage, {
    body: { kind: 'waste', ingredientId: chicken, qty: 3_000_000, reason: 'spoiled' },
  })
  await t.drainEvents()
  expect(await nextMorning()).toEqual({ stock: 0, unbilled: -5_400, owed: 0, waste: 5_400, changes: 0 })

  await company.owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number: 'C-1',
      date: '2027-01-03',
      lines: [
        {
          account: 'stock',
          description: 'Chicken used',
          ingredientId: chicken,
          qty: 3_000_000,
          netFils: 5_400,
          vatFils: 0,
          consigned: true,
        },
      ],
    },
  })
  await t.drainEvents()
  expect(await nextMorning()).toEqual({ stock: 0, unbilled: 0, owed: -5_400, waste: 5_400, changes: 0 })
})
