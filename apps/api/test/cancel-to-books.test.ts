import { ledgerApi, orderingApi, paymentsApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

// Part of a sent line is cancelled before it is made: the shelf and the books must give that part back.

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
const flour = crypto.randomUUID()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  const owner = company.owner
  const supplier = crypto.randomUUID()
  await owner.call(purchasingApi.saveSupplier, { params: { id: supplier }, body: { name: 'Gulf Foods' } })
  await owner.call(stockApi.saveIngredient, {
    params: { id: flour },
    body: { name: 'Flour', category: 'dry', baseUnit: 'g' } as never,
  })
  // 100 g a pizza, at AED 10 a kilo: each pizza costs one dirham.
  await owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.margherita },
    body: { outputQty: 1_000, lines: [{ ingredientId: flour, qty: 100_000 }] } as never,
  })
  await owner.call(purchasingApi.postBill, {
    body: {
      supplierId: supplier,
      number: 'B1',
      date: '2027-01-01',
      receiveNow: true,
      lines: [
        {
          account: 'stock',
          description: 'Flour',
          ingredientId: flour,
          qty: 10_000_000,
          netFils: 10_000,
          vatFils: 0,
        },
      ],
    },
  })
  await t.drainEvents()
})
afterAll(() => t.close())

const onShelf = async () =>
  (await company.owner.call(stockApi.list)).find((r) => r.id === flour)?.onHandQty ?? 0
const account = async (name: string) => {
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-01' },
  })
  const row = trialBalance.find((a) => a.name === name)
  return row ? row.debitFils - row.creditFils : 0
}
const figures = async () => ({
  flour: await onShelf(),
  cost: await account('Cost of food and drink sold'),
  stock: await account('Food and drink in stock'),
})

async function threePizzas(table: string) {
  const owner = company.owner
  const order = await owner.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [table] } })
  const view = await owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 3_000 }], send: true },
  })
  await t.drainEvents()
  return { id: order.id, lineId: view.lines[0]?.id ?? '', checkId: view.checks[0]?.id ?? '' }
}
const cancel = async (lineId: string, qty: number, made = false) => {
  await company.owner.call(orderingApi.cancelLine, {
    params: { id: lineId },
    body: { reason: 'Guest changed their mind', made, qty },
  })
  await t.drainEvents()
}
/** What changed between two readings: grams off the shelf, and fils of cost and of stock. */
const since = async (before: Awaited<ReturnType<typeof figures>>) => {
  const now = await figures()
  return { flour: now.flour - before.flour, cost: now.cost - before.cost, stock: now.stock - before.stock }
}

describe('cancelling part of a sent line', () => {
  it('puts the flour back and takes the cost out of the books', async () => {
    const before = await figures()
    const order = await threePizzas(tables.T1)
    expect(await since(before)).toEqual({ flour: -300_000, cost: 300, stock: -300 })
    await cancel(order.lineId, 1_000)
    expect(await since(before)).toEqual({ flour: -200_000, cost: 200, stock: -200 })
    // And again from what is left of the same line, then the last one.
    await cancel(order.lineId, 1_000)
    expect(await since(before)).toEqual({ flour: -100_000, cost: 100, stock: -100 })
    await cancel(order.lineId, 1_000)
    expect(await since(before)).toEqual({ flour: 0, cost: 0, stock: 0 })
  })

  it('keeps what was made as used', async () => {
    const before = await figures()
    const order = await threePizzas(tables.T2)
    await cancel(order.lineId, 1_000, true)
    expect(await since(before)).toEqual({ flour: -300_000, cost: 300, stock: -300 })
  })

  it('does the same when the line was split between two bills first', async () => {
    const before = await figures()
    const order = await threePizzas(tables.T3)
    await company.owner.call(orderingApi.split, {
      params: { id: order.id },
      body: { by: 'items', checks: [[order.lineId], [order.lineId]] },
    })
    await cancel(order.lineId, 1_000)
    expect(await since(before)).toEqual({ flour: -200_000, cost: 200, stock: -200 })
  })

  it('counts the dishes that were cancelled out of the menu figures', async () => {
    const report = await company.owner.call(stockApi.menuEngineering, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    const pizza = report.rows.find((r) => r.menuItemId === menu.items.margherita)
    // Nine were ordered so far: three and one of them were cancelled before they were made.
    expect(pizza).toMatchObject({ sold: 5, costFils: 100 })
  })

  it('leaves the shelf alone when money for one of them is given back after eating', async () => {
    const owner = company.owner
    const order = await threePizzas(tables.T4)
    await cancel(order.lineId, 1_000)
    await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 50_000 } })
    const check = await owner.call(paymentsApi.check, { params: { id: order.checkId } })
    const { invoiceId } = await owner.call(paymentsApi.pay, {
      params: { id: order.checkId },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: check.cashDueFils },
    })
    await t.drainEvents()
    const before = await figures()
    const sales = await account('Food sales')
    await owner.call(paymentsApi.refund, {
      params: { id: invoiceId as string },
      body: { refundId: crypto.randomUUID(), lines: [{ lineId: order.lineId, qty: 1_000 }], reason: 'Cold' },
    })
    await t.drainEvents()
    expect(await since(before)).toEqual({ flour: 0, cost: 0, stock: 0 })
    // Half of the two that were paid for.
    const back = (await account('Food sales')) - sales
    expect(back).toBeGreaterThan(0)
    expect(back).toBeCloseTo(-sales / 2, -2)
  })
})
