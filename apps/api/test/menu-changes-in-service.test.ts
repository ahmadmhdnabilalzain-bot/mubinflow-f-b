import { catalogApi, complianceApi, orderingApi, type PromotionInput, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  await t.drainEvents()
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.as(company, async (ctx) => {
    await ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute()
    await ctx.tx.updateTable('catalog.promotion').set({ status: 'archived' }).execute()
    await ctx.tx.updateTable('catalog.item').set({ allergens: [] }).execute()
  })
})

const call = () => company.owner
const open = async (table: 'T1' | 'T2' | 'T3' | 'T4') =>
  (await call().call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [tables[table]] } })).id
const allergicToNuts = (id: string) =>
  call().call(orderingApi.updateOrder, { params: { id }, body: { allergies: ['tree_nuts'] } })
const add = (id: string, menuItemId: string, qty = 1, send = true, holdCourses: number[] = []) =>
  call().call(orderingApi.addLines, {
    params: { id },
    body: {
      lines: [{ menuItemId, qty: qty * 1_000, course: holdCourses.length ? 2 : 0 }],
      send,
      holdCourses,
    },
  })
const order = (id: string) => call().call(orderingApi.order, { params: { id } })
/** The owner finds out that the dish has nuts in it, while the table is sitting. */
const nutsFound = (menuItemId: string) =>
  t.as(company, (ctx) =>
    ctx.tx
      .updateTable('catalog.item')
      .set({ allergens: ['tree_nuts'] })
      .where('id', '=', menuItemId)
      .execute(),
  )

describe('an allergen the owner adds during service', () => {
  it('stops a dish that was saved but not yet sent', async () => {
    const id = await open('T1')
    await allergicToNuts(id)
    await add(id, menu.items.margherita, 1, false)
    await nutsFound(menu.items.margherita)
    await expect(
      call().call(orderingApi.send, { params: { id }, body: { holdCourses: [] } }),
    ).rejects.toMatchObject({ code: 'allergy' })
    await call().call(orderingApi.send, { params: { id }, body: { holdCourses: [], confirmAllergy: true } })
    expect((await order(id)).lines[0]?.allergyConflicts).toEqual(['tree_nuts'])
  })

  it('reaches the kitchen on a course that was being held', async () => {
    const id = await open('T2')
    await allergicToNuts(id)
    await add(id, menu.items.margherita, 1, true, [2])
    await nutsFound(menu.items.margherita)
    await call().call(orderingApi.fire, { params: { id }, body: { course: 2 } })
    const ticket = (await call().call(orderingApi.kitchen, { query: {} })).tickets.find(
      (k) => k.orderId === id,
    )
    expect(ticket?.lines[0]?.allergyConflicts).toEqual(['tree_nuts'])
  })

  it('is shown on a dish the kitchen already has, when the owner corrects the dish', async () => {
    const id = await open('T4')
    await allergicToNuts(id)
    await add(id, menu.items.margherita)
    const item = await call().call(catalogApi.getItem, { params: { id: menu.items.margherita } })
    const { id: _, status: __, placements: ___, ...input } = item
    await call().call(catalogApi.updateItem, {
      params: { id: menu.items.margherita },
      body: { ...input, allergens: ['tree_nuts'], allergensConfirmed: true },
    })
    await t.drainEvents()
    const ticket = (await call().call(orderingApi.kitchen, { query: {} })).tickets.find(
      (k) => k.orderId === id,
    )
    expect(ticket?.lines[0]?.allergyConflicts).toEqual(['tree_nuts'])
  })

  it('never takes a warning away that was there when it was ordered', async () => {
    const id = await open('T3')
    await nutsFound(menu.items.margherita)
    await add(id, menu.items.margherita, 1, false)
    await t.as(company, (ctx) => ctx.tx.updateTable('catalog.item').set({ allergens: [] }).execute())
    await allergicToNuts(id)
    await expect(
      call().call(orderingApi.send, { params: { id }, body: { holdCourses: [] } }),
    ).rejects.toMatchObject({ code: 'allergy' })
  })
})

describe('an offer the owner changes during service', () => {
  const offer = (id: string, over: Partial<z.input<typeof PromotionInput>> = {}) =>
    call().call(catalogApi.savePromotion, {
      params: { id },
      body: {
        name: 'Two for one',
        nameAr: null,
        kind: 'buy_get',
        buyItemIds: [menu.items.latte],
        buyQty: 1,
        getItemIds: [menu.items.latte],
        getQty: 1,
        percentOff: 10_000,
        amountOff: null,
        code: null,
        maxPerOrder: null,
        maxPerDay: null,
        maxTotal: null,
        stackable: false,
        priority: 0,
        branchIds: null,
        channels: [],
        schedule: null,
        ...over,
      },
    })

  it('ending it leaves what was already ordered as it was, and gives nothing new', async () => {
    const promotion = newId()
    await offer(promotion)
    const id = await open('T1')
    await add(id, menu.items.latte, 2)
    const given = (await order(id)).totals.discountFils
    expect(given).toBeGreaterThan(0)

    t.clock.advance({ minutes: 5 })
    await call().call(catalogApi.archivePromotion, { params: { id: promotion } })
    t.clock.advance({ minutes: 5 })
    await add(id, menu.items.latte, 2)
    expect((await order(id)).totals.discountFils).toBe(given)
  })

  it('making it smaller changes only what is ordered from then on', async () => {
    const promotion = newId()
    await offer(promotion)
    const id = await open('T2')
    await add(id, menu.items.latte, 2)
    const price = (await order(id)).lines[0]?.unitPriceFils ?? 0

    t.clock.advance({ minutes: 5 })
    await offer(promotion, { percentOff: 5_000 })
    t.clock.advance({ minutes: 5 })
    await add(id, menu.items.latte, 2)
    expect((await order(id)).totals.discountFils).toBe(price + Math.round(price / 2))
    expect((await call().call(catalogApi.listPromotions)).filter((p) => p.status === 'active')).toHaveLength(
      1,
    )
  })
})

describe('a recall after the recipe changed', () => {
  it('keeps the dishes that had the batch then, and those that get it only as a swap', async () => {
    const chicken = newId()
    const oat = newId()
    const milk = newId()
    for (const [id, name] of [
      [chicken, 'Chicken'],
      [oat, 'Oat milk'],
      [milk, 'Milk'],
    ] as const) {
      await call().call(stockApi.saveIngredient, {
        params: { id },
        body: { name, baseUnit: 'g', category: 'other' },
      })
    }
    const recipe = (
      kind: 'item' | 'option',
      target: string,
      lines: { ingredientId: string; mode?: 'add' }[],
    ) =>
      call().call(stockApi.saveRecipe, {
        params: { kind, id: target },
        body: { outputQty: 1_000, lines: lines.map((l) => ({ ...l, qty: 100_000 })) },
      })
    await recipe('item', menu.items.margherita, [{ ingredientId: chicken }])
    await recipe('item', menu.items.latte, [{ ingredientId: milk }])
    await call().call(stockApi.saveRecipe, {
      params: { kind: 'option', id: menu.options.Oat ?? '' },
      body: {
        outputQty: 1_000,
        lines: [
          { ingredientId: milk, qty: 0, mode: 'remove' },
          { ingredientId: oat, qty: 100_000, mode: 'add' },
        ],
      },
    })

    const id = await open('T4')
    await add(id, menu.items.margherita)
    await add(id, menu.items.latte)
    // From tomorrow the pizza has no chicken. What was sold today had it.
    t.clock.advance({ days: 1 })
    await recipe('item', menu.items.margherita, [{ ingredientId: milk }])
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
            batchCode: 'LOT-9',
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
    const batches = await call().call(complianceApi.batches, { query: {} })
    const detail = await call().call(complianceApi.batch, { params: { id: batches[0]?.id ?? '' } })
    expect(detail.days.flatMap((d) => d.items.map((i) => i.menuItemId))).toContain(menu.items.margherita)
  })
})
