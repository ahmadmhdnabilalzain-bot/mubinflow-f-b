import { identityApi, ledgerApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** A bill entered after its month, with the goods not yet taken in: they came when the bill says. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('does not leave that month, or this one, asking for the bill it has', async () => {
  const company = await t.company()
  const { owner } = company
  await owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const tonic = newId()
  await owner.call(stockApi.saveIngredient, {
    params: { id: tonic },
    body: { name: 'Tonic', category: 'drinks', baseUnit: 'pc', storage: 'ambient' },
  })
  const supplierId = newId()
  await owner.call(purchasingApi.saveSupplier, { params: { id: supplierId }, body: { name: 'Mixers Co' } })
  await owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number: 'DEC-1',
      date: '2026-12-15',
      receiveNow: true,
      lines: [
        {
          account: 'stock',
          description: 'Tonic',
          ingredientId: tonic,
          qty: 24_000,
          netFils: 5_000,
          vatFils: 0,
        },
      ],
    },
  })
  await t.drainEvents()
  for (const month of ['2026-12', '2027-01']) {
    const { steps } = await owner.call(ledgerApi.monthEnd, { query: { month } })
    expect(steps.find((s) => s.key === 'bills_in')).toMatchObject({ done: true, amountFils: 0 })
  }
})
