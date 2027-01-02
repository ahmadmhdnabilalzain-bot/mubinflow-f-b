import { stockApi as api, purchasingApi as buy, catalogApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A supplier raises a price: the dishes it hurts, and the price that repairs each one. */
let t: TestApp
let company: TestCompany
let menu: SeededMenu
let supplier: string
let chicken: string
let cream: string

const ingredient = async (name: string) => {
  const id = crypto.randomUUID()
  await company.owner.call(api.saveIngredient, {
    params: { id },
    body: { name, category: 'poultry', baseUnit: 'g' },
  })
  return id
}
const recipe = (dish: string, lines: [string, number][]) =>
  company.owner.call(api.saveRecipe, {
    params: { kind: 'item', id: dish },
    body: { outputQty: 1_000, lines: lines.map(([ingredientId, qty]) => ({ ingredientId, qty })) },
  })
/** One kilogram of each, at `netFils`. */
async function bill(number: string, date: string, lines: [string, number][]) {
  await company.owner.call(buy.postBill, {
    body: {
      supplierId: supplier,
      number,
      date,
      receiveNow: true,
      lines: lines.map(([ingredientId, netFils]) => ({
        account: 'stock' as const,
        description: 'goods',
        ingredientId,
        qty: 1_000_000,
        netFils,
        vatFils: 0,
      })),
    },
  })
  await t.drainEvents()
}
const shock = () => company.owner.call(api.priceShock)
const reprice = (itemId: string, oldFils: number, newFils: number) => {
  const change = {
    all: false,
    sectionIds: [],
    itemTypes: [],
    itemIds: [itemId],
    kind: 'amount' as const,
    value: newFils - oldFils,
    roundToFils: 1 as const,
  }
  return company.owner.call(catalogApi.applyPrices, {
    body: { change, expected: [{ itemId, oldFils, newFils }] },
  })
}

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  supplier = crypto.randomUUID()
  await company.owner.call(buy.saveSupplier, { params: { id: supplier }, body: { name: 'Gulf Poultry' } })
  chicken = await ingredient('Chicken breast')
  cream = await ingredient('Cream')
  // Latte: AED 20.00 on the menu, AED 19.05 without VAT.
  await recipe(menu.items.latte, [
    [chicken, 10_000],
    [cream, 1_000],
  ])
  await recipe(menu.items.mojito, [[cream, 1_000]])
  // Before: chicken AED 400 a kilogram, cream AED 100.
  await bill('A1', '2026-11-20', [
    [chicken, 40_000],
    [cream, 10_000],
  ])
})
afterAll(() => t.close())

describe('price shock', () => {
  it('is quiet while prices hold', async () => {
    expect(await shock()).toMatchObject({ ingredients: [], dishes: [] })
  })

  it('names the dishes a dearer bill pushes over the target, each once, with the price that repairs it', async () => {
    // Both double. Latte: 10 g chicken 800 + 1 g cream 20 = AED 8.20, was AED 4.10.
    await bill('A2', '2027-01-01', [
      [chicken, 80_000],
      [cream, 20_000],
    ])
    const found = await shock()
    expect(found.targetCostBp).toBe(3_000)
    expect(found.ingredients.map((i) => [i.name, i.riseBp, i.supplierName])).toEqual([
      ['Chicken breast', 10_000, 'Gulf Poultry'],
      ['Cream', 10_000, 'Gulf Poultry'],
    ])
    // The mojito holds only 1 g of cream and stays far under the target.
    expect(found.dishes).toMatchObject([
      {
        menuItemId: menu.items.latte,
        priceFils: 2_000,
        costBeforeFils: 410,
        costFils: 820,
        costBp: 4_304,
        // 820 × 1.05 ÷ 30% = 28.70, up to the next 25 fils.
        repairFils: 2_875,
        loses: false,
        ingredientIds: [chicken, cream],
      },
    ])
  })

  it('is repaired by one press through the usual price change, once', async () => {
    await expect(reprice(menu.items.latte, 2_000, 2_875)).resolves.toEqual({ changed: 1 })
    await t.drainEvents()
    expect((await shock()).dishes).toEqual([])
    // A second press from an old screen changes nothing.
    await expect(reprice(menu.items.latte, 2_000, 2_875)).rejects.toMatchObject({ code: 'prices_changed' })
    const history = await company.owner.call(catalogApi.priceHistory, { query: { itemId: menu.items.latte } })
    expect(history).toMatchObject([{ oldFils: 2_000, newFils: 2_875 }])
  })

  it('says when a dish now sells for less than it costs', async () => {
    await bill('A3', '2027-01-01', [[chicken, 400_000]])
    const [dish] = (await shock()).dishes
    // 10 g chicken AED 40 against AED 27.38 without VAT.
    expect(dish).toMatchObject({ menuItemId: menu.items.latte, loses: true })
    expect(dish?.repairFils).toBe(14_075)
  })

  it('is closed to a cook, and another company sees nothing of it', async () => {
    const cook = await t.person(company, 'kitchen')
    await expect(cook.call(api.priceShock)).rejects.toMatchObject({ code: 'forbidden' })
    const store = await t.person(company, 'store_keeper')
    await expect(store.call(api.priceShock)).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    expect(await other.owner.call(api.priceShock)).toMatchObject({ ingredients: [], dishes: [] })
  })
})
