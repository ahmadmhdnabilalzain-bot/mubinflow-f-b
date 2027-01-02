import { catalogApi, identityApi, orderingApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { sellableMenu } from '../src/modules/catalog/index.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** The menu follows the stock: from a delivery, through orders, to what a guest is offered. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const G = 1_000
const PIECE = 1_000
let company: TestCompany
let menu: SeededMenu
let supplier: string
let milk: string

beforeEach(async () => {
  company = await t.company()
  menu = await seedMenu(t, company)
  supplier = newId()
  await company.owner.call(purchasingApi.saveSupplier, { params: { id: supplier }, body: { name: 'Dairy' } })
  milk = await ingredient('Milk', 'ml')
  // 200 ml a latte.
  await recipe('item', menu.items.latte, [{ ingredientId: milk, qty: 200 * G }])
  await follow({})
})

async function ingredient(name: string, baseUnit: 'g' | 'ml' | 'pc', extra: object = {}) {
  const id = newId()
  await company.owner.call(stockApi.saveIngredient, {
    params: { id },
    body: { name, category: 'other', baseUnit, ...extra } as never,
  })
  return id
}
const recipe = (kind: 'item' | 'option', id: string, lines: object[]) =>
  company.owner.call(stockApi.saveRecipe, {
    params: { kind, id },
    body: { outputQty: 1_000, lines } as never,
  })
async function follow(change: object) {
  await company.owner.call(catalogApi.saveSettings, { body: { autoSoldOut: true, ...change } })
  await t.drainEvents()
}
async function deliver(ingredientId: string, qty: number) {
  await company.owner.call(purchasingApi.receive, {
    body: {
      supplierId: supplier,
      lines: [{ ingredientId, packName: 'Pack', packQty: qty, packs: 1_000, priceFils: 500 }],
    },
  })
  await t.drainEvents()
}
const guestMenu = () => t.as(company, (ctx) => sellableMenu(ctx, { channel: 'table_qr' }))
const item = async (id: string) => (await guestMenu()).items.find((i) => i.id === id)
const out = async (id: string) => (await item(id))?.soldOut
const listed = async (id: string) =>
  (await guestMenu()).menus.some((m) => m.sections.some((s) => s.itemIds.includes(id)))
const optionOut = async (itemId: string, optionId: string) =>
  (await item(itemId))?.groups.flatMap((g) => g.options).find((o) => o.id === optionId)?.soldOut

const line = (menuItemId: string, qty = 1_000, options: string[] = []) => ({
  id: newId(),
  menuItemId,
  qty,
  options: options.map((name) => ({ optionId: menu.options[name] ?? '', qty: 1 })),
})
async function order(...lines: ReturnType<typeof line>[]) {
  const opened = await company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  await company.owner.call(orderingApi.addLines, { params: { id: opened.id }, body: { lines, send: true } })
  return opened.id
}
const latte = (milkChoice = 'Full fat') => line(menu.items.latte, 1_000, [milkChoice])
const sellAndSettle = async (...lines: ReturnType<typeof line>[]) => {
  await order(...lines)
  await t.drainEvents()
}
const rows = () => company.owner.call(catalogApi.stockFollow)

describe('what cannot be made leaves the menu and comes back', () => {
  it('goes with the last one sold and returns with the next delivery', async () => {
    await deliver(milk, 400 * G)
    expect(await out(menu.items.latte)).toBe(false)
    await sellAndSettle(latte())
    expect(await out(menu.items.latte)).toBe(false)
    await sellAndSettle(latte())
    expect(await out(menu.items.latte)).toBe(true)
    // The reason shown is what is there now, not what there was before the last one went.
    expect((await rows()).find((r) => r.itemId === menu.items.latte)?.short).toMatchObject({ qty: 0 })
    await deliver(milk, 1_000 * G)
    expect(await out(menu.items.latte)).toBe(false)
    const told = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(told.items.some((n) => n.kind === 'catalog.stock_out')).toBe(true)
  })

  it('keeps the dish and drops only the milk while oat can be poured instead', async () => {
    const oat = await ingredient('Oat drink', 'ml')
    await recipe('option', menu.options.Oat ?? '', [
      { ingredientId: milk, qty: 0, mode: 'remove' },
      { ingredientId: oat, qty: 200 * G },
    ])
    await deliver(milk, 200 * G)
    await deliver(oat, 200 * G)
    await sellAndSettle(latte())
    expect(await optionOut(menu.items.latte, menu.options['Full fat'] ?? '')).toBe(true)
    expect(await optionOut(menu.items.latte, menu.options.Oat ?? '')).toBe(false)
    expect(await out(menu.items.latte)).toBe(false)
    await sellAndSettle(latte('Oat'))
    expect(await out(menu.items.latte)).toBe(true)
    await deliver(milk, 1_000 * G)
    expect(await optionOut(menu.items.latte, menu.options['Full fat'] ?? '')).toBe(false)
    expect(await out(menu.items.latte)).toBe(false)
  })

  it('takes only the choice that ran out, and the dish when nothing is left to choose', async () => {
    // A drink whose only difference is which one is poured.
    const cola = await ingredient('Cola can', 'pc')
    await recipe('item', menu.items.latte, [])
    await recipe('option', menu.options['Full fat'] ?? '', [{ ingredientId: milk, qty: 200 * G }])
    await recipe('option', menu.options.Oat ?? '', [{ ingredientId: cola, qty: PIECE }])
    await deliver(milk, 200 * G)
    await deliver(cola, PIECE)
    await sellAndSettle(latte('Oat'))
    expect(await optionOut(menu.items.latte, menu.options.Oat ?? '')).toBe(true)
    expect(await out(menu.items.latte)).toBe(false)
    await sellAndSettle(latte('Full fat'))
    expect(await out(menu.items.latte)).toBe(true)
    // The set menu keeps going with the other drink.
    expect(await out(menu.items.lunch)).toBe(false)
  })

  it('stops at the reserve, and hides instead where the branch wants that', async () => {
    await deliver(milk, 600 * G)
    await follow({ reserve: 3 })
    expect(await out(menu.items.latte)).toBe(false)
    await sellAndSettle(latte())
    expect(await out(menu.items.latte)).toBe(true)
    expect(await listed(menu.items.latte)).toBe(true)
    await follow({ reserve: 3, show: 'hide' })
    expect(await listed(menu.items.latte)).toBe(false)
    await follow({ reserve: 1, show: 'hide' })
    expect(await listed(menu.items.latte)).toBe(true)
  })

  it('tells an order that comes too late, and gives the last one to one of two', async () => {
    await deliver(milk, 200 * G)
    const both = await Promise.allSettled([order(latte()), order(latte())])
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    const refused = both.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(refused.reason).toMatchObject({ code: 'sold_out' })
    await t.drainEvents()
    await expect(order(latte())).rejects.toMatchObject({ code: 'sold_out' })
  })

  it('puts back what was cancelled before it was made', async () => {
    await deliver(milk, 200 * G)
    const id = await order(latte())
    await t.drainEvents()
    expect(await out(menu.items.latte)).toBe(true)
    const [sent] = (await company.owner.call(orderingApi.order, { params: { id } })).lines
    await company.owner.call(orderingApi.cancelLine, {
      params: { id: sent?.id ?? '' },
      body: { reason: 'Changed their mind', made: false },
    })
    await t.drainEvents()
    expect(await out(menu.items.latte)).toBe(false)
  })
})

describe('figures that cannot be trusted', () => {
  it('never empties a menu over what was never delivered or is below zero, and asks for a count', async () => {
    // Nothing was ever delivered: selling takes it below zero.
    await sellAndSettle(latte())
    expect(await out(menu.items.latte)).toBe(false)
    expect((await rows()).find((r) => r.itemId === menu.items.latte)).toMatchObject({
      out: false,
      countNeeded: true,
    })
  })

  it('takes a person at their word until the next delivery, and asks for a count', async () => {
    await deliver(milk, 200 * G)
    await sellAndSettle(latte())
    const there = { itemId: menu.items.latte, action: 'available' as const }
    await company.owner.call(catalogApi.setAvailability, { body: there })
    expect(await out(menu.items.latte)).toBe(false)
    await sellAndSettle(latte())
    expect(await out(menu.items.latte)).toBe(false)
    const told = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(told.items.some((n) => n.kind === 'catalog.stock_count')).toBe(true)
    t.clock.advance({ minutes: 1 })
    // 200 ml were sold that the books did not have: 300 delivered leaves 100, not enough for one.
    await deliver(milk, 300 * G)
    expect(await out(menu.items.latte)).toBe(true)
  })

  it('never undoes what a person switched off', async () => {
    await deliver(milk, 200 * G)
    await company.owner.call(catalogApi.setAvailability, {
      body: { itemId: menu.items.latte, action: 'sold_out', for: 'manual' },
    })
    await sellAndSettle(line(menu.items.margherita, 1_000, ['Regular']))
    await deliver(milk, 1_000 * G)
    expect(await out(menu.items.latte)).toBe(true)
  })

  it('asks first where wanted, or when much would go at once', async () => {
    await follow({ askFirst: true })
    await deliver(milk, 200 * G)
    await sellAndSettle(latte())
    expect(await out(menu.items.latte)).toBe(false)
    expect((await rows()).find((r) => r.itemId === menu.items.latte)).toMatchObject({ asked: true })
    await company.owner.call(catalogApi.answerStockFollow, { body: { itemId: menu.items.latte, out: true } })
    expect(await out(menu.items.latte)).toBe(true)
  })

  it('leaves a dish alone that never follows', async () => {
    await company.owner.call(catalogApi.neverFollowStock, {
      params: { id: menu.items.latte },
      body: { never: true },
    })
    await deliver(milk, 200 * G)
    await sellAndSettle(latte())
    await sellAndSettle(latte())
    expect(await out(menu.items.latte)).toBe(false)
  })
})

describe('bottles and cans', () => {
  it('work without anybody writing a recipe, by their name', async () => {
    const can = await ingredient('Margherita', 'pc')
    const one = () => line(menu.items.margherita, 1_000, ['Regular'])
    await deliver(can, PIECE)
    await sellAndSettle(one())
    expect(await out(menu.items.margherita)).toBe(true)
    await deliver(can, 6 * PIECE)
    expect(await out(menu.items.margherita)).toBe(false)
  })
})
