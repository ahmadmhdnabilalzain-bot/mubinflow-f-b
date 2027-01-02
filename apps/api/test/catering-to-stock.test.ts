import { cateringApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { books, giveTrn } from './payments-fixture.ts'

// A catering event takes its ingredients out of stock once, and shows what it cost and earned.

const id = () => crypto.randomUUID()
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('a catering event and the store room', () => {
  it('lists the ingredients, takes them once and books their cost', async () => {
    const company = await t.company({ venueTypes: ['catering'] })
    const menu = await seedMenu(t, company)
    await giveTrn(company)
    const owner = company.owner
    const rice = id()
    await owner.call(stockApi.saveIngredient, {
      params: { id: rice },
      body: { name: 'Rice', category: 'other', baseUnit: 'g' },
    })
    await owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: menu.items.margherita },
      body: { outputQty: 1_000, lines: [{ ingredientId: rice, qty: 200_000 }] },
    })
    const eventId = id()
    await owner.call(cateringApi.saveEvent, {
      params: { id: eventId },
      body: { title: 'Lunch', clientName: 'Noor', day: '2027-02-01', guests: 40 },
    })
    await owner.call(cateringApi.addQuote, {
      params: { id: eventId },
      body: {
        id: id(),
        guests: 40,
        lines: [
          {
            id: id(),
            kind: 'per_head',
            name: 'Rice dish',
            menuItemId: menu.items.margherita,
            unitFils: 5_250,
          },
          { id: id(), kind: 'per_head', name: 'Coffee', menuItemId: menu.items.latte, unitFils: 0 },
        ],
      },
    })
    const before = await owner.call(cateringApi.costs, { params: { id: eventId } })
    // 40 portions of 200 g. The latte has no recipe, so the list says it is not complete.
    expect(before.ingredients).toMatchObject([{ name: 'Rice', qty: 8_000_000 }])
    expect(before).toMatchObject({ dishesWithoutRecipe: 1, netSalesFils: 200_000, goodsTakenAt: null })
    await expect(owner.call(cateringApi.takeGoods, { params: { id: eventId } })).rejects.toMatchObject({
      code: 'not_accepted',
    })
    await owner.call(cateringApi.accept, { params: { id: eventId }, body: { version: 1 } })
    await owner.call(cateringApi.takeGoods, { params: { id: eventId } })
    await owner.call(cateringApi.takeGoods, { params: { id: eventId } })
    await t.drainEvents()
    const levels = await owner.call(stockApi.log)
    expect(levels).toBeTruthy()
    const onHand = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('stock.movement').select(['qty', 'kind']).where('ingredientId', '=', rice).execute(),
    )
    expect(onHand).toEqual([{ qty: -8_000_000, kind: 'sale' }])
    const after = await owner.call(cateringApi.setOtherCost, {
      params: { id: eventId },
      body: { otherCostFils: 30_000 },
    })
    expect(after.goodsTakenAt).toBeTruthy()
    expect(after.profitFils).toBe(200_000 - after.ingredientCostFils - 30_000)
    await expect(
      owner.call(cateringApi.setStatus, { params: { id: eventId }, body: { status: 'cancelled' } }),
    ).rejects.toMatchObject({ code: 'goods_taken' })
    const b = await books(company, '2027-01-01')
    expect(Object.values(b).reduce((s, x) => s + x, 0)).toBe(0)
  })
})
