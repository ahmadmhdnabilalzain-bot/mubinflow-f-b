import { orderingApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { sellableMenu } from '../src/modules/catalog/index.ts'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

/** Something else in the recipe, followed from the shelf to the kitchen ticket. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('costs and deducts the stand-in, warns of its allergens everywhere and never drops one', async () => {
  const company = await t.company()
  const { owner } = company
  const menu = await seedMenu(t, company)
  const tables = await seedTables(t, company)
  const waiter = await t.person(company, 'waiter')
  const kitchen = await t.person(company, 'kitchen')
  const ingredient = async (name: string, allergens: ('milk' | 'tree_nuts')[]) => {
    const id = crypto.randomUUID()
    await owner.call(stockApi.saveIngredient, {
      params: { id },
      body: { name, category: 'drinks', baseUnit: 'ml', allergens },
    })
    return id
  }
  const milk = await ingredient('Milk', ['milk'])
  const almond = await ingredient('Almond drink', ['tree_nuts'])
  await owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.latte },
    body: { outputQty: 1_000, lines: [{ ingredientId: milk, qty: 200_000 }] },
  })
  const supplierId = crypto.randomUUID()
  await owner.call(purchasingApi.saveSupplier, { params: { id: supplierId }, body: { name: 'Dairy' } })
  for (const [number, ingredientId, netFils] of [
    ['D-1', milk, 6_000],
    ['D-2', almond, 15_000],
  ] as const) {
    await owner.call(purchasingApi.postBill, {
      body: {
        supplierId,
        number,
        date: '2027-01-01',
        receiveNow: true,
        lines: [
          { account: 'stock', description: number, ingredientId, qty: 10_000_000, netFils, vatFils: 0 },
        ],
      },
    })
  }
  await t.drainEvents()

  const latte = async () =>
    (await t.as(company, (ctx) => sellableMenu(ctx, { channel: 'waiter' }))).items.find(
      (i) => i.id === menu.items.latte,
    )
  const onShelf = async (id: string) => (await owner.call(stockApi.list)).find((s) => s.id === id)?.onHandQty

  // A table with a nut allergy has ordered a latte that is not made yet.
  const order = await waiter.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
  })
  await waiter.call(orderingApi.updateOrder, { params: { id: order.id }, body: { allergies: ['tree_nuts'] } })
  const send = (lines: { menuItemId: string; qty: number; confirmAllergy?: boolean }[]) =>
    waiter.call(orderingApi.addLines, { params: { id: order.id }, body: { lines, send: true } })
  await send([{ menuItemId: menu.items.latte, qty: 1_000 }])
  await t.drainEvents()
  expect(await onShelf(milk)).toBe(10_000_000 - 200_000)

  const id = crypto.randomUUID()
  await owner.call(stockApi.saveSubstitute, {
    params: { id },
    body: { ingredientId: milk, substituteId: almond, ratioBp: 12_500 },
  })
  expect(await owner.call(stockApi.substitutes)).toMatchObject([
    { activeSince: null, dishes: [{ menuItemId: menu.items.latte, adds: ['tree_nuts'] }] },
  ])
  // The cook may say it has run out.
  await kitchen.call(stockApi.startSubstitute, { params: { id } })
  // The menu knows at once: both allergens, the old one still there.
  expect(await latte()).toMatchObject({
    allergens: ['milk', 'tree_nuts'],
    substituteAllergens: ['tree_nuts'],
  })
  await t.drainEvents()
  // The ticket already with the kitchen flags it for this table.
  const board = await kitchen.call(orderingApi.kitchen, { query: {} })
  expect(board.tickets.find((k) => k.orderId === order.id)?.lines[0]?.allergyConflicts).toEqual(['tree_nuts'])
  // Ordering another asks first, and even "no milk" in the cup does not remove the nuts.
  await expect(send([{ menuItemId: menu.items.latte, qty: 1_000 }])).rejects.toMatchObject({
    code: 'allergy',
  })
  await send([{ menuItemId: menu.items.latte, qty: 1_000, confirmAllergy: true }])
  await t.drainEvents()
  expect(await onShelf(almond)).toBe(10_000_000 - 250_000)
  expect(await onShelf(milk)).toBe(10_000_000 - 200_000)
  // Each sale is costed with what went into it: 200 ml of milk, then 250 ml of almond drink.
  const costed = await t.as(company, (ctx) =>
    ctx.tx.selectFrom('stock.saleLine').select('costFils').orderBy('costFils').execute(),
  )
  expect(costed.map((c) => c.costFils)).toEqual([120, 375])
  await kitchen.call(stockApi.stopSubstitute, { params: { id } })
  expect(await latte()).toMatchObject({ allergens: ['milk'], substituteAllergens: [] })
})
