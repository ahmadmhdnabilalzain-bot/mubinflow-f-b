import {
  catalogApi,
  complianceApi,
  identityApi,
  ledgerApi,
  orderingApi,
  purchasingApi,
  stockApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** A supplier recall, followed from the store room to the menu, the order list and the books. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
const dough = newId()
const supplierId = newId()
const KILO = 1_000_000

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  const { owner } = company
  await owner.call(stockApi.saveIngredient, {
    params: { id: dough },
    body: { name: 'Pizza dough', category: 'dry', baseUnit: 'g' },
  })
  await owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.margherita },
    body: { outputQty: 1_000, lines: [{ ingredientId: dough, qty: 250_000 }] },
  })
  await owner.call(purchasingApi.saveSupplier, { params: { id: supplierId }, body: { name: 'Gulf Foods' } })
  await owner.call(catalogApi.saveSettings, { body: { autoSoldOut: true } })
  await receive('D-1', 4)
  await owner.call(stockApi.saveLevel, { params: { id: dough }, body: { reorderQty: 2 * KILO } })
})
afterAll(() => t.close())

/** Lets every module hear the news. A minute passes, as the menu goes by what it heard last. */
async function settle() {
  await t.drainEvents()
  t.clock.advance({ minutes: 1 })
}

async function receive(batchCode: string, kilos: number) {
  await company.owner.call(purchasingApi.receive, {
    body: {
      supplierId,
      lines: [
        {
          ingredientId: dough,
          packName: '1 kg',
          packQty: KILO,
          packs: kilos * 1_000,
          priceFils: 2_000,
          batchCode,
          expiresOn: '2027-01-20',
        },
      ],
    },
  })
  await settle()
}
const shelf = async () => (await company.owner.call(stockApi.list)).find((i) => i.id === dough)
const soldOut = async () =>
  (await company.owner.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })).items.find(
    (i) => i.id === menu.items.margherita,
  )?.soldOut
const batch = async (code: string) =>
  (await company.owner.call(complianceApi.batches, { query: {} })).find((b) => b.batchCode === code)?.id ?? ''
const pizza = async (table: string) => {
  const order = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [table] },
  })
  await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      send: true,
      lines: [
        {
          menuItemId: menu.items.margherita,
          qty: 1_000,
          options: [{ optionId: menu.options.Regular ?? '' }],
        },
      ],
    },
  })
  await settle()
}
const warnings = async (kind: string) =>
  (await company.owner.call(identityApi.listNotifications, { query: {} })).items.filter(
    (n) => n.kind === kind,
  )

it('takes dishes off the menu when the only batch is blocked, and asks to buy more', async () => {
  expect(await shelf()).toMatchObject({ onHandQty: 4 * KILO, blockedQty: 0, low: false })
  const params = { id: await batch('D-1') }
  await company.owner.call(complianceApi.blockBatch, { params, body: { reason: 'Supplier recall' } })
  await settle()
  // It is still on the shelf, but nobody can count on it.
  expect(await shelf()).toMatchObject({ onHandQty: 4 * KILO, blockedQty: 4 * KILO, low: true, toFix: false })
  expect(await soldOut()).toBe(true)
  expect(await warnings('stock.low')).toHaveLength(1)
  // The morning list has it too.
  const now = t.clock.now().toISOString()
  t.clock.set('2027-01-02T05:30:00Z')
  await t.app.worker.runDueSchedules()
  expect(await warnings('stock.low_list')).toMatchObject([{ params: { count: 1 } }])
  t.clock.set(now)
  const [suggestion] = await company.owner.call(purchasingApi.suggestions)
  expect(suggestion?.lines).toMatchObject([{ ingredientId: dough, onHandQty: 0, packs: 4_000 }])
})

it('cooks from the next delivery and leaves the blocked batch alone', async () => {
  await receive('D-2', 3)
  expect(await soldOut()).toBe(false)
  await pizza(tables.T1)
  const detail = await company.owner.call(stockApi.detail, { params: { id: dough } })
  expect(Object.fromEntries(detail.batches.map((b) => [b.code, [b.qty, b.blocked]]))).toEqual({
    'D-1': [4 * KILO, true],
    'D-2': [2_750_000, false],
  })
})

it('takes what was thrown away off the shelf and into the books once', async () => {
  const params = { id: await batch('D-1') }
  await company.owner.call(complianceApi.recallAction, {
    params,
    // More than is left of it: the rest was cooked before anybody knew.
    body: { action: 'disposed', qty: 5 * KILO, note: 'In the sealed bin' },
  })
  await settle()
  expect(await shelf()).toMatchObject({ onHandQty: 2_750_000, blockedQty: 0 })
  const log = await company.owner.call(stockApi.log)
  expect(log).toMatchObject([{ kind: 'waste', reason: 'recalled', qty: 4 * KILO, by: 'Owner' }])
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-01' },
  })
  expect(trialBalance.find((a) => a.name === 'Waste')).toMatchObject({ debitFils: 8_000 })
})

it('uses a batch again once it is released', async () => {
  const params = { id: await batch('D-2') }
  await company.owner.call(complianceApi.blockBatch, { params, body: { reason: 'Same symptoms' } })
  await settle()
  expect(await soldOut()).toBe(true)
  await company.owner.call(complianceApi.recallAction, {
    params,
    body: { action: 'released', note: 'The laboratory found nothing' },
  })
  await settle()
  expect(await soldOut()).toBe(false)
  expect(await shelf()).toMatchObject({ blockedQty: 0, low: false })
})
