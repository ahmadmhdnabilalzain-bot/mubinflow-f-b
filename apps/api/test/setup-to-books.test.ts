import {
  catalogApi,
  guestsApi,
  orderingApi,
  paymentsApi,
  setupApi,
  stockApi,
  taxApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { books, counterOrder, giveTrn } from './payments-fixture.ts'

// A new café from the setup guide to its first sale, followed to the trial balance: the sample menu, opening stock
// and a recipe from files, a gift card brought over from the old till and used, and a practice sale that leaves no trace.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const id = () => crypto.randomUUID()

describe('from the setup guide to the books', () => {
  it('accounts for every fil', async () => {
    const company = await t.company({ venueTypes: ['cafe'] })
    await giveTrn(company)
    const owner = company.owner
    await owner.call(setupApi.takeSample)
    await owner.call(setupApi.publishSample)
    const bring = (kind: 'ingredients' | 'recipes' | 'gift_cards', rows: Record<string, string>[]) =>
      owner.call(setupApi.runImport, { body: { kind, apply: true, rows } })
    await bring('ingredients', [{ name: 'Milk', unit: 'l', openingQty: '10', openingPrice: '5' }])
    await bring('recipes', [{ dish: 'Flat white', ingredient: 'Milk', quantity: '200', unit: 'ml' }])
    await bring('gift_cards', [{ code: 'CARD-7788', balance: '50' }])
    await owner.call(setupApi.markStep, { params: { key: 'charges' }, body: { mark: 'done' } })
    await owner.call(setupApi.goLive)
    await t.drainEvents()
    const opening = { 'Food and drink in stock': 5_000, 'Gift cards not yet used': -5_000 }
    expect(await books(company, '2027-01-01')).toEqual(opening)

    const dish = (await owner.call(catalogApi.listItems)).find((i) => i.name === 'Flat white')
    const order = () => counterOrder(owner, [{ menuItemId: dish?.id ?? '', qty: 1_000 }])

    await owner.call(orderingApi.startPractice, { body: {} })
    const practice = await order()
    await owner.call(paymentsApi.pay, {
      params: { id: practice.checkId },
      body: { paymentId: id(), method: 'cash', amountFils: practice.totalFils },
    })
    await owner.call(orderingApi.stopPractice, { body: {} })
    await t.drainEvents()
    expect(await books(company, '2027-01-01')).toEqual(opening)

    const real = await order()
    const paid = await owner.call(paymentsApi.pay, {
      params: { id: real.checkId },
      body: { paymentId: id(), method: 'gift_card', amountFils: real.totalFils, code: 'card7788' },
    })
    await t.drainEvents()
    const { invoice } = await owner.call(taxApi.getInvoice, { params: { id: paid.invoiceId as string } })
    expect(invoice.totals.totalFils).toBe(2_200)
    expect(invoice.totals).toMatchObject({ netFils: 2_095, vatFils: 105 })
    // 200 ml of milk at AED 5 a litre is AED 1. The gift card paid, and the opening balances of stock and card cancel.
    expect(await books(company, '2027-01-01')).toEqual({
      'Food and drink in stock': 4_900,
      'Cost of food and drink sold': 100,
      'Gift cards not yet used': -2_800,
      'Drink sales': -2_095,
      'VAT collected on sales': -105,
    })
    expect((await owner.call(guestsApi.checkValue, { body: { code: 'CARD-7788' } })).balance).toBe(2_800)
    const milk = (await owner.call(stockApi.list)).find((i) => i.name === 'Milk')
    expect(milk?.onHandQty).toBe(9_800_000)
    const today = (await owner.call(setupApi.oldTill))[0]
    expect(today?.newFils).toBe(2_200)
  })
})
