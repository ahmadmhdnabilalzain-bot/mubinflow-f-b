import { guestOrderingApi as api, catalogApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A guest's menu may only call a dish free of something when everything that can be in it has been checked. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true })
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
})
afterAll(() => t.close())

const dishes = async () => {
  const guest = await phoneAt(t, company, tables.T1 ?? '')
  const found = (await guest.call(api.menu)).items
  return (id: string) => found.find((i) => i.id === id) ?? expect.fail('not on the menu')
}
const check = async (name: string) => {
  const group = (await company.owner.call(catalogApi.listGroups)).find((g) => g.name === name)
  if (!group) throw new Error(`no group ${name}`)
  const { id, usedBy: _, ...input } = group
  await company.owner.call(catalogApi.saveGroup, {
    params: { id },
    body: { ...input, allergensChecked: true },
  })
}

describe('whether a dish’s allergens are known', () => {
  it('needs the dish checked and every question that adds food to it', async () => {
    expect((await dishes())(menu.items.latte).allergensKnown).toBe(false)
    await check('Milk')
    expect((await dishes())(menu.items.latte).allergensKnown).toBe(true)
    // Sizes and leaving things out add nothing; the extras still have to be checked.
    expect((await dishes())(menu.items.margherita).allergensKnown).toBe(false)
    await check('Extras')
    expect((await dishes())(menu.items.margherita).allergensKnown).toBe(true)
  })

  it('names what the recipe holds although nobody marked the dish with it', async () => {
    const pine = crypto.randomUUID()
    await company.owner.call(stockApi.saveIngredient, {
      params: { id: pine },
      body: {
        name: 'Pine nuts',
        category: 'dry',
        baseUnit: 'g',
        storage: 'ambient',
        allergens: ['tree_nuts'],
      },
    })
    await company.owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: menu.items.margherita },
      body: { outputQty: 1_000, lines: [{ ingredientId: pine, qty: 5_000 }] },
    } as never)
    expect((await dishes())(menu.items.margherita).allergens).toContain('tree_nuts')
  })
})
