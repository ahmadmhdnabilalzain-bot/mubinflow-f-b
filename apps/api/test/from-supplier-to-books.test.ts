import {
  complianceApi,
  identityApi,
  ledgerApi,
  orderingApi,
  purchasingApi,
  stockApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { applyPayment } from '../src/modules/ordering/index.ts'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** One delivery and one sale, followed through every module they touch. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
const dough = newId()
const beans = newId()
const KILO = 1_000_000

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  for (const [id, name, baseUnit] of [
    [dough, 'Pizza dough', 'g'],
    [beans, 'Coffee beans', 'g'],
  ] as const) {
    await company.owner.call(stockApi.saveIngredient, {
      params: { id },
      body: { name, category: 'dry', baseUnit },
    })
  }
  for (const [item, ingredientId, grams] of [
    [menu.items.margherita, dough, 250],
    [menu.items.latte, beans, 18],
  ] as const) {
    await company.owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: item },
      body: { outputQty: 1_000, lines: [{ ingredientId, qty: grams * 1_000 }] },
    })
  }
  await t.drainEvents()
})
afterAll(() => t.close())

const onHand = async () => {
  const rows = await company.owner.call(stockApi.list)
  return Object.fromEntries(rows.map((r) => [r.name, r.onHandQty / 1_000]))
}
const today = () => t.clock.now().toISOString().slice(0, 10)
const books = async () => {
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: today() },
  })
  return Object.fromEntries(trialBalance.map((a) => [a.name, (a.debitFils - a.creditFils) / 100]))
}

const supplierId = newId()

it('takes a delivery into stock and, with the bill, into the books at what it really cost', async () => {
  await company.owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Gulf Foods', trn: '100123456700003' },
  })
  await company.owner.call(purchasingApi.receive, {
    body: {
      supplierId,
      lines: [
        {
          ingredientId: dough,
          packName: '1 kg',
          packQty: KILO,
          packs: 10_000,
          priceFils: 2_000,
          batchCode: 'D-1',
        },
        { ingredientId: beans, packName: '1 kg', packQty: KILO, packs: 1_000, priceFils: 8_000 },
      ],
    },
  })
  await t.drainEvents()
  expect(await onHand()).toEqual({ 'Pizza dough': 10_000, 'Coffee beans': 1_000 })

  // The bill asks a dirham more for each kilo of dough.
  const [receipt] = await company.owner.call(purchasingApi.receipts)
  const line = (ingredientId: string) =>
    receipt?.lines.find((l) => l.ingredientId === ingredientId)?.id ?? null
  await company.owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number: 'GF-77',
      date: today(),
      lines: [
        {
          account: 'stock',
          description: 'Pizza dough',
          ingredientId: dough,
          qty: 10 * KILO,
          netFils: 21_000,
          vatFils: 1_050,
          receiptLineId: line(dough),
        },
        {
          account: 'stock',
          description: 'Coffee beans',
          ingredientId: beans,
          qty: KILO,
          netFils: 8_000,
          vatFils: 400,
          receiptLineId: line(beans),
        },
      ],
    },
  })
  await t.drainEvents()
  expect(await onHand()).toEqual({ 'Pizza dough': 10_000, 'Coffee beans': 1_000 })
  // Nothing is left waiting for a bill: the extra dirhams are part of what the goods are worth.
  expect(await books()).toEqual({
    'Food and drink in stock': 290,
    'VAT to claim back': 14.5,
    'Owed to suppliers': -304.5,
  })
})

it('takes every dish of a set out of stock, into the cost of the sale and onto the trace of the batch', async () => {
  const order = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
  })
  const sent = await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      send: true,
      lines: [
        {
          menuItemId: menu.items.lunch,
          qty: 2_000,
          choices: [
            {
              stepId: menu.steps.main,
              menuItemId: menu.items.margherita,
              options: [{ optionId: menu.options.Regular ?? '' }],
            },
            {
              stepId: menu.steps.drink,
              menuItemId: menu.items.latte,
              options: [],
            },
          ],
        },
      ],
    },
  })
  await t.drainEvents()
  expect(await onHand()).toEqual({ 'Pizza dough': 9_500, 'Coffee beans': 964 })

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
  // 500 g of dough at 21.00 and 36 g of beans at 80.00 a kilo.
  expect(await books()).toEqual({
    'Card payments on the way to the bank': 118,
    'Food and drink in stock': 276.62,
    'VAT to claim back': 14.5,
    'Owed to suppliers': -304.5,
    'VAT collected on sales': -5.62,
    'Food sales': -112.38,
    'Cost of food and drink sold': 13.38,
  })

  const [batch] = await company.owner.call(complianceApi.batches, { query: { search: 'D-1' } })
  expect(batch).toMatchObject({ ingredientName: 'Pizza dough', supplierName: 'Gulf Foods' })
  const trace = await company.owner.call(complianceApi.batch, { params: { id: batch?.id ?? '' } })
  expect(trace.orderIds).toEqual([order.id])
})

it('puts every dish of a cancelled set back on the shelf', async () => {
  const before = await onHand()
  const order = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T2] },
  })
  const sent = await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      send: true,
      lines: [
        {
          menuItemId: menu.items.lunch,
          qty: 1_000,
          choices: [
            {
              stepId: menu.steps.main,
              menuItemId: menu.items.margherita,
              options: [{ optionId: menu.options.Regular ?? '' }],
            },
            { stepId: menu.steps.drink, menuItemId: menu.items.latte, options: [] },
          ],
        },
      ],
    },
  })
  await t.drainEvents()
  expect(await onHand()).not.toEqual(before)
  await company.owner.call(orderingApi.cancelLine, {
    params: { id: sent.lines[0]?.id ?? '' },
    body: { reason: 'Changed their mind', made: false },
  })
  await t.drainEvents()
  expect(await onHand()).toEqual(before)
})

it('takes goods that go back to the supplier out of stock and off what is owed', async () => {
  const before = await books()
  const [bill] = await company.owner.call(purchasingApi.bills)
  const { lines } = await company.owner.call(purchasingApi.bill, { params: { id: bill?.id ?? '' } })
  await company.owner.call(purchasingApi.creditBill, {
    params: { id: bill?.id ?? '' },
    body: {
      number: 'GF-77-C',
      date: today(),
      reason: 'Dough past its date',
      lines: [
        {
          billLineId: lines.find((l) => l.ingredientId === dough)?.id ?? '',
          netFils: 4_200,
          vatFils: 210,
          returnedQty: 2 * KILO,
        },
      ],
    },
  })
  await t.drainEvents()
  expect(await onHand()).toMatchObject({ 'Pizza dough': 7_500 })
  const after = await books()
  expect(after['Goods received, bill not yet in']).toBeUndefined()
  const moved = (name: string) => Math.round(((after[name] ?? 0) - (before[name] ?? 0)) * 100) / 100
  expect(moved('Owed to suppliers')).toBe(44.1)
  expect(moved('Food and drink in stock')).toBe(-42)
  expect(moved('VAT to claim back')).toBe(-2.1)
})

it('sets the books each morning to what the shelves are worth at the prices of now', async () => {
  const shelves = async () =>
    (await company.owner.call(stockApi.list)).reduce((sum, s) => sum + (s.valueFils ?? 0), 0) / 100
  // With this choice the last bill prices everything on the shelf, also what was bought before it got dearer.
  await company.owner.call(stockApi.saveCosting, {
    body: { method: { kind: 'last_bill' }, targetCostBp: 3_000, alertRiseBp: 500 },
  })
  await company.owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number: 'GF-78',
      date: today(),
      receiveNow: true,
      lines: [
        {
          account: 'stock',
          description: 'Pizza dough',
          ingredientId: dough,
          qty: KILO,
          netFils: 2_600,
          vatFils: 130,
        },
      ],
    },
  })
  await t.drainEvents()
  const before = await books()
  const gap = Math.round(((await shelves()) - (before['Food and drink in stock'] ?? 0)) * 100) / 100
  expect(gap).toBeGreaterThan(30)

  t.clock.advance({ hours: 20 })
  await t.app.worker.runDueSchedules()
  await t.app.worker.runDueSchedules()
  await t.drainEvents()
  const after = await books()
  expect(after['Food and drink in stock']).toBe(await shelves())
  expect(after['Changes in what stock is worth']).toBe(-gap)
})

it('counts VAT as part of what food costs when the company is not registered for VAT', async () => {
  const small = await t.company()
  const flour = newId()
  const miller = newId()
  await small.owner.call(stockApi.saveIngredient, {
    params: { id: flour },
    body: { name: 'Flour', category: 'dry', baseUnit: 'g' },
  })
  await small.owner.call(purchasingApi.saveSupplier, {
    params: { id: miller },
    body: { name: 'Gulf Foods', trn: '100123456700003' },
  })
  const line = { vatFils: 500, netFils: 10_000 }
  await small.owner.call(purchasingApi.postBill, {
    body: {
      supplierId: miller,
      number: '1',
      date: today(),
      receiveNow: true,
      lines: [
        { ...line, account: 'stock', description: 'Flour', ingredientId: flour, qty: 10 * KILO },
        { ...line, account: 'cleaning', description: 'Soap' },
      ],
    },
  })
  await t.drainEvents()
  const [row] = await small.owner.call(stockApi.list)
  expect(row).toMatchObject({ onHandQty: 10 * KILO, valueFils: 10_500 })
  const { trialBalance } = await small.owner.call(ledgerApi.statements, {
    query: { from: today(), to: today() },
  })
  expect(trialBalance.map((a) => [a.name, a.debitFils - a.creditFils])).toEqual([
    ['Food and drink in stock', 10_500],
    ['Owed to suppliers', -21_000],
    ['Cleaning and hygiene', 10_500],
  ])
})
