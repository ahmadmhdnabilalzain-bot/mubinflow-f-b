import { stockApi as api, purchasingApi as buy } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** Something cannot be had: what else would do, with what it adds and what it costs. */
let t: TestApp
let company: TestCompany
let menu: SeededMenu
let milk: string
let oat: string
let soy: string
let flour: string

const ingredient = async (name: string, allergens: string[], category = 'dairy', baseUnit = 'ml') => {
  const id = crypto.randomUUID()
  await company.owner.call(api.saveIngredient, {
    params: { id },
    body: { name, category, baseUnit, allergens } as never,
  })
  return id
}
const of = (id: string) => company.owner.call(api.alternatives, { params: { id } })

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  milk = await ingredient('Milk', ['milk'])
  oat = await ingredient('Oat drink', ['gluten'])
  soy = await ingredient('Soy drink', ['soy'])
  flour = await ingredient('Flour', ['gluten'], 'dry', 'g')
  const supplier = crypto.randomUUID()
  await company.owner.call(buy.saveSupplier, { params: { id: supplier }, body: { name: 'Dairy Co' } })
  // Milk AED 6 a litre, oat drink AED 12. Only oat drink is on the shelf after this; soy was never bought.
  await company.owner.call(buy.postBill, {
    body: {
      supplierId: supplier,
      number: 'M1',
      date: '2027-01-01',
      receiveNow: true,
      lines: [
        [milk, 600],
        [oat, 1_200],
      ].map(([ingredientId, netFils]) => ({
        account: 'stock' as const,
        description: 'goods',
        ingredientId: ingredientId as string,
        qty: 1_000_000,
        netFils: netFils as number,
        vatFils: 0,
      })),
    },
  })
  await company.owner.call(api.saveRecipe, {
    params: { kind: 'item', id: menu.items.latte },
    body: { outputQty: 1_000, lines: [{ ingredientId: milk, qty: 200_000 }] },
  })
  await t.drainEvents()
})
afterAll(() => t.close())

describe('what else can I use', () => {
  it('offers what is measured the same way and of the same kind, what is on the shelf first', async () => {
    const found = await of(milk)
    expect(found.dishes).toBe(1)
    expect(found.alternatives.map((a) => a.name)).toEqual(['Oat drink', 'Soy drink'])
    expect(found.alternatives[0]).toMatchObject({
      ingredientId: oat,
      allergens: ['gluten'],
      onHandQty: 1_000_000,
      costChangeBp: 10_000,
      ruleId: null,
      // 200 ml: AED 1.20 of milk, AED 2.40 of oat drink.
      dishes: [{ menuItemId: menu.items.latte, adds: ['gluten'], costFils: 120, costWithFils: 240 }],
    })
    // Never bought: no price is made up.
    expect(found.alternatives[1]).toMatchObject({
      ingredientId: soy,
      onHandQty: 0,
      unitCostMicro: null,
      costChangeBp: null,
      dishes: [{ adds: ['soy'], costFils: 120, costWithFils: null }],
    })
  })

  it('puts the swap the kitchen has agreed first, with its own ratio', async () => {
    const id = crypto.randomUUID()
    await company.owner.call(api.saveSubstitute, {
      params: { id },
      body: {
        ingredientId: milk,
        substituteId: soy,
        ratioBp: 5_000,
        targets: [],
        note: null,
        archived: false,
      },
    })
    const found = await of(milk)
    expect(found.alternatives[0]).toMatchObject({ ingredientId: soy, ruleId: id, ratioBp: 5_000 })
    // A thing agreed as a stand-in is offered whatever its kind, as long as it is measured alike.
    expect(found.alternatives.map((a) => a.ingredientId)).not.toContain(flour)
  })

  it('shows a cook what it adds but no cost, and another company nothing', async () => {
    const cook = await t.person(company, 'kitchen')
    const found = await cook.call(api.alternatives, { params: { id: milk } })
    const first = found.alternatives.find((a) => a.ingredientId === oat)
    expect(first).toMatchObject({
      unitCostMicro: null,
      costChangeBp: null,
      dishes: [{ adds: ['gluten'], costFils: null, costWithFils: null }],
    })
    const other = await t.company()
    await expect(other.owner.call(api.alternatives, { params: { id: milk } })).rejects.toMatchObject({
      code: 'not_found',
    })
  })
})
