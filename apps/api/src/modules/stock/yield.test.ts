import { identityApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
const fish = crypto.randomUUID()
const sauce = crypto.randomUUID()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  for (const [id, name, kind] of [
    [fish, 'Hamour, whole', 'bought'],
    [sauce, 'Sauce', 'prepared'],
  ] as const) {
    await company.owner.call(stockApi.saveIngredient, {
      params: { id },
      body: { name, baseUnit: 'g', category: 'seafood', kind },
    })
  }
  await company.owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.margherita },
    body: { outputQty: 1_000, lines: [{ ingredientId: fish, qty: 200_000 }] },
  })
})
afterAll(() => t.close())

const book = () => company.owner.call(stockApi.yieldBook, { params: { id: fish } })
const weigh = (inKg: number, outKg: number, who = company.owner, sendingKey = crypto.randomUUID()) =>
  who.call(stockApi.recordYield, {
    params: { id: fish },
    body: { inQty: inKg * 1_000_000, outQty: outKg * 1_000_000, sendingKey },
  })

describe('a yield test', () => {
  it('offers the share of the last three weighings, and counts a weighing sent twice once', async () => {
    expect(await book()).toMatchObject({ usableBp: 10_000, suggestedBp: null, tests: [] })
    const key = crypto.randomUUID()
    await weigh(10, 5, company.owner, key)
    await weigh(10, 5, company.owner, key)
    expect((await book()).tests).toHaveLength(1)
    t.clock.advance({ minutes: 1 })
    await weigh(2, 0.8)
    t.clock.advance({ minutes: 1 })
    await weigh(2, 0.9)
    t.clock.advance({ minutes: 1 })
    await weigh(2, 0.8)
    // The first, a better box, has dropped out.
    expect((await book()).suggestedBp).toBe(4_167)
    expect((await book()).usableBp).toBe(10_000)
  })

  it('changes the cost of the dish once it is applied, and only by somebody who may', async () => {
    const dish = () =>
      company.owner.call(stockApi.recipe, { params: { kind: 'item', id: menu.items.margherita } })
    const before = await dish()
    const cook = await t.person(company, 'kitchen')
    await weigh(2, 1, cook)
    await expect(
      cook.call(stockApi.applyYield, { params: { id: fish }, body: { usableBp: 5_000 } }),
    ).rejects.toMatchObject({ status: 403 })
    const after = await company.owner.call(stockApi.applyYield, {
      params: { id: fish },
      body: { usableBp: 5_000 },
    })
    expect(after.usableBp).toBe(5_000)
    // Twice as much of the whole fish has to be taken for the same plate.
    const grown = await dish()
    expect(grown.shares[0]?.grossQty).toBe((before.shares[0]?.grossQty ?? 0) * 2)
  })

  it('needs the right in every branch to change what the whole company costs by', async () => {
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const here = await t.person(company, 'manager', { branchId: company.branchId })
    await expect(
      here.call(stockApi.applyYield, { params: { id: fish }, body: { usableBp: 6_000 } }),
    ).rejects.toMatchObject({ status: 403 })
    expect((await book()).usableBp).toBe(5_000)
  })

  it('refuses more out than in, and weighing what the kitchen prepares', async () => {
    await expect(weigh(1, 2)).rejects.toMatchObject({ code: 'yield_more_than_in' })
    await expect(
      company.owner.call(stockApi.recordYield, {
        params: { id: sauce },
        body: { inQty: 1_000, outQty: 900, sendingKey: crypto.randomUUID() },
      }),
    ).rejects.toMatchObject({ code: 'yield_bought_only' })
  })

  it('is kept from another company', async () => {
    const other = await t.company()
    await expect(other.owner.call(stockApi.yieldBook, { params: { id: fish } })).rejects.toMatchObject({
      status: 404,
    })
  })
})
