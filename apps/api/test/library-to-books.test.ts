import {
  catalogApi,
  identityApi,
  ledgerApi,
  libraryApi,
  orderingApi,
  purchasingApi,
  stockApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { applyPayment } from '../src/modules/ordering/index.ts'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

/** A dish taken from the library, followed into the menu, the kitchen, the store room and the books. */

let t: TestApp
let company: TestCompany
let tables: Awaited<ReturnType<typeof seedTables>>
let itemId: string
let menuId: string

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  tables = await seedTables(t, company)
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  const me = await company.owner.call(identityApi.me)
  const brandId = me.brands[0]?.id ?? ''
  menuId = (
    await company.owner.call(catalogApi.createMenu, {
      body: { brandId, name: 'Menu', nameAr: 'القائمة', channels: [], branchIds: null, schedule: null },
    })
  ).id
  const added = await company.owner.call(libraryApi.add, {
    body: {
      brandId,
      menuId,
      sectionId: null,
      confirmed: true,
      recipes: true,
      ingredients: [],
      options: true,
      groups: [],
      dishes: [{ key: 'margherita', priceFils: 4_200 }],
    },
  })
  itemId = added.added[0]?.itemId ?? ''
  await company.owner.call(catalogApi.publishMenu, { params: { id: menuId } })
  await t.drainEvents()
})
afterAll(() => t.close())

const today = () => t.clock.now().toISOString().slice(0, 10)
const books = async () => {
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: today() },
  })
  return Object.fromEntries(trialBalance.map((a) => [a.name, (a.debitFils - a.creditFils) / 100]))
}
const onHand = async () =>
  Object.fromEntries((await company.owner.call(stockApi.list)).map((r) => [r.name, r.onHandQty / 1_000]))

it('costs the dish from what was paid, takes it out of stock and books it to the fil', async () => {
  const supplierId = newId()
  await company.owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Gulf Foods', trn: '100123456700003' },
  })
  const stock = await company.owner.call(stockApi.list)
  const id = (name: string) => stock.find((s) => s.name === name)?.id ?? ''
  // [ingredient, grams or ml, price in fils]
  const bought = [
    ['Pizza dough', 10_000, 20_000],
    ['Tomato sauce', 5_000, 5_000],
    ['Mozzarella', 5_000, 15_000],
    ['Fresh basil', 1_000, 4_000],
    ['Olive oil', 5_000, 15_000],
    ['Salt', 1_000, 200],
  ] as const
  await company.owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number: 'GF-1',
      date: today(),
      receiveNow: true,
      lines: bought.map(([name, qty, netFils]) => ({
        account: 'stock' as const,
        description: name,
        ingredientId: id(name),
        qty: qty * 1_000,
        netFils,
        vatFils: netFils / 20,
      })),
    },
  })
  await t.drainEvents()

  const [dish] = await company.owner.call(stockApi.dishes)
  // 500 + 90 + 330 + 17.14 (3 g of basil at 70% yield) + 24 + 0.40 fils.
  expect(dish).toMatchObject({ menuItemId: itemId, costFils: 962, hasRecipe: true, incomplete: false })

  const order = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
  })
  const sent = await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { send: true, lines: [{ menuItemId: itemId, qty: 2_000 }] },
  })
  await t.drainEvents()
  expect(await onHand()).toEqual({
    'Pizza dough': 9_500,
    'Tomato sauce': 4_820,
    Mozzarella: 4_780,
    // 2 × 3 g, of which 70% is usable.
    'Fresh basil': 991.429,
    'Olive oil': 4_984,
    Salt: 996,
    // Made for the extras, none bought yet.
    Mushrooms: 0,
    Olives: 0,
    'Beef pepperoni': 0,
  })

  const check = sent.checks[0]
  await t.as(company, (ctx) =>
    applyPayment(ctx, check?.id ?? '', {
      paymentId: newId(),
      method: 'card',
      amountFils: check?.openFils ?? 0,
      tipFils: 0,
    }),
  )
  await t.drainEvents()
  expect(await books()).toEqual({
    'Card payments on the way to the bank': 84,
    'Food and drink in stock': 572.77,
    'VAT to claim back': 29.6,
    'Owed to suppliers': -621.6,
    'VAT collected on sales': -4,
    'Food sales': -80,
    'Cost of food and drink sold': 19.23,
  })
})

it('takes a large one with extra cheese out of stock as its options say', async () => {
  const before = await onHand()
  const groups = await company.owner.call(catalogApi.listGroups)
  const option = (name: string) => groups.flatMap((g) => g.options).find((o) => o.name === name)?.id ?? ''
  const order = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T2] },
  })
  const sent = await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      send: true,
      lines: [
        {
          menuItemId: itemId,
          qty: 1_000,
          options: [{ optionId: option('Large') }, { optionId: option('Extra cheese') }],
        },
      ],
    },
  })
  // 42.00, 15.00 for the large one and 7.00 for the cheese.
  expect(sent.checks[0]?.openFils).toBe(6_400)
  await t.drainEvents()
  const after = await onHand()
  const used = (name: string) => Math.round(((before[name] ?? 0) - (after[name] ?? 0)) * 1_000) / 1_000
  // The large recipe is 1.4 of the regular one; the extra cheese is 40 g on top.
  expect(used('Pizza dough')).toBe(350)
  expect(used('Mozzarella')).toBe(194)
})
