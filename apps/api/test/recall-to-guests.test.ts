import { complianceApi, guestsApi, orderingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

describe('a recall', () => {
  it('leaves out dishes whose recipe had none of the batch, and lists the guests to tell', async () => {
    const owner = company.owner
    const menu = await seedMenu(t, company)
    const tables = await seedTables(t, company)
    const chicken = newId()
    const milk = newId()
    for (const [id, name] of [
      [chicken, 'Chicken'],
      [milk, 'Milk'],
    ] as const) {
      await owner.call(stockApi.saveIngredient, {
        params: { id },
        body: { name, baseUnit: 'g', category: 'other' },
      })
    }
    const recipe = (dish: string, ingredientId: string) =>
      owner.call(stockApi.saveRecipe, {
        params: { kind: 'item', id: dish },
        body: { outputQty: 1_000, lines: [{ ingredientId, qty: 100_000, mode: 'add' }] },
      })
    await recipe(menu.items.margherita, chicken)
    await recipe(menu.items.latte, milk)

    const { id: guestId } = await owner.call(guestsApi.create, {
      body: { name: 'Rana', phones: ['0501234567'], language: 'en', tags: [], avoids: [] },
    })
    const order = await owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1] },
    })
    await owner.call(orderingApi.attachGuest, { params: { id: order.id }, body: { guestId } })
    await owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        lines: [
          { menuItemId: menu.items.margherita, qty: 1_000 },
          { menuItemId: menu.items.latte, qty: 1_000 },
          { menuItemId: menu.items.steak, qty: 300_000 },
        ],
        send: true,
        holdCourses: [],
      },
    })
    await t.as(company, (ctx) =>
      ctx.emit('purchasing.goods_received', {
        receiptId: newId(),
        supplierId: newId(),
        supplierName: 'Fresh Farms',
        supplierNameAr: null,
        receivedOn: '2027-01-01',
        valueFils: 1_000,
        lines: [
          {
            ingredientId: chicken,
            ingredientName: 'Chicken',
            ingredientNameAr: null,
            batchId: null,
            batchCode: 'LOT-1',
            qty: 1_000_000,
            baseUnit: 'g',
            expiresOn: null,
            temperatureTenthC: 30,
            storage: 'chilled',
          },
        ],
      } as never),
    )
    await t.drainEvents()

    const [batch] = await owner.call(complianceApi.batches, { query: {} })
    const params = { id: batch?.id ?? '' }
    const detail = await owner.call(complianceApi.batch, { params })
    const sold = detail.days[0]?.items ?? []
    // The latte's recipe has no chicken. The steak has no recipe, so nobody can say.
    expect(sold.map((i) => [i.menuItemId, i.noRecipe ?? false]).sort()).toEqual(
      [
        [menu.items.margherita, false],
        [menu.items.steak, true],
      ].sort(),
    )
    expect(await owner.call(complianceApi.batchContacts, { params })).toMatchObject([
      { name: 'Rana', phone: '+971501234567', lastOn: '2027-01-01' },
    ])
  })
})
