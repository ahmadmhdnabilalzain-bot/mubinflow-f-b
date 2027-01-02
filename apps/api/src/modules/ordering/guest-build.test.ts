import { guestOrderingApi as api, catalogApi, orderingApi, stockApi } from '@mubinflow/contracts'
import { dishAllergens, dishCalories, spiceChoice } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A guest builds a dish their way: what the phone shows has to be what the server then holds the order to. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
})
afterAll(() => t.close())

const groupNamed = async (name: string) => {
  const group = (await company.owner.call(catalogApi.listGroups)).find((g) => g.name === name)
  if (!group) throw new Error(`no group ${name}`)
  return group
}
const saveCalories = async (name: string, calories: Record<string, number>) => {
  const { id, usedBy: _, ...input } = await groupNamed(name)
  await company.owner.call(catalogApi.saveGroup, {
    params: { id },
    body: { ...input, options: input.options.map((o) => ({ ...o, calories: calories[o.name] ?? null })) },
  })
}
const margherita = async () => {
  const guest = await phoneAt(t, company, tables.T1 ?? '')
  const items = (await guest.call(api.menu)).items
  const dish = items.find((i) => i.id === menu.items.margherita) ?? expect.fail('not on the menu')
  const options = dish.groups.flatMap((g) => g.options)
  const option = (name: string) => options.find((o) => o.name === name) ?? expect.fail(`no option ${name}`)
  return { guest, dish, option }
}

describe('a dish built the guest’s way', () => {
  it('says what each choice does to the calories, also when it takes some away', async () => {
    await saveCalories('Extras', { 'Extra cheese': 120 })
    await saveCalories('Leave out', { 'No onion': -15 })
    const { dish, option } = await margherita()
    expect(option('Extra cheese').calories).toBe(120)
    expect(option('No onion').calories).toBe(-15)
    expect(option('Cashew pesto').calories).toBeNull()
    expect(
      dishCalories(800, [
        { calories: 120, qty: 2 },
        { calories: -15, qty: 1 },
      ]),
    ).toBe(1_025)
    // A dish with no figure of its own gets none from its choices.
    expect(dishCalories(dish.calories, [{ calories: 120, qty: 1 }])).toBeNull()
  })

  it('counts what the recipe of an extra holds, on the menu and when it is ordered', async () => {
    const sesame = crypto.randomUUID()
    await company.owner.call(stockApi.saveIngredient, {
      params: { id: sesame },
      body: { name: 'Tahini', category: 'dry', baseUnit: 'g', storage: 'ambient', allergens: ['sesame'] },
    })
    const before = await margherita()
    const cheese = before.option('Extra cheese')
    expect(cheese.addsAllergens).not.toContain('sesame')
    await company.owner.call(stockApi.saveRecipe, {
      params: { kind: 'option', id: cheese.id },
      body: { outputQty: 1_000, lines: [{ ingredientId: sesame, qty: 5_000 }] },
    } as never)
    const { guest, dish, option } = await margherita()
    const chosen = option('Extra cheese')
    expect(dishAllergens(dish, [chosen])).toContain('sesame')
    expect(dish.allergens).not.toContain('sesame')

    // The same answer from the server: a guest allergic to sesame is asked before it goes to the kitchen.
    const line = { menuItemId: dish.id, qty: 1_000, options: [{ optionId: chosen.id, qty: 1 }] }
    await expect(
      guest.call(api.send, { body: { lines: [line], allergies: ['sesame'], allergyConsent: true } }),
    ).rejects.toMatchObject({ code: 'allergy' })
    expect((await company.owner.call(orderingApi.board, { query: {} } as never)).orders).toHaveLength(0)
  })
})

describe('how hot (E44)', () => {
  it('is a question the owner marks, and the guest’s menu says which it is', async () => {
    const id = crypto.randomUUID()
    const option = (name: string, nameAr: string) => ({
      id: crypto.randomUUID(),
      name,
      nameAr,
      priceFils: 0,
      isDefault: false,
      maxQty: 1,
      addsAllergens: [],
      removesAllergens: [],
      removesTag: null,
      calories: null,
    })
    await company.owner.call(catalogApi.saveGroup, {
      params: { id },
      body: {
        kind: 'choice',
        name: 'How hot?',
        nameAr: 'درجة الحدّة؟',
        min: 0,
        max: 1,
        spice: true,
        options: [option('Mild', 'خفيف'), option('Hot', 'حار')],
      },
    })
    const detail = await company.owner.call(catalogApi.getItem, { params: { id: menu.items.margherita } })
    await company.owner.call(catalogApi.updateItem, {
      params: { id: menu.items.margherita },
      body: { ...detail, groupIds: [...detail.groupIds, id] } as never,
    })
    expect((await groupNamed('How hot?')).spice).toBe(true)
    const { guest, dish, option: chosen } = await margherita()
    const group = dish.groups.find((g) => g.spice) ?? expect.fail('no spice question')
    expect(spiceChoice(group.options, 1)?.name).toBe('Hot')
    // Fewer steps than remembered: the hottest there is.
    expect(spiceChoice(group.options, 5)?.name).toBe('Hot')

    // The kitchen is told with the dish.
    await guest.call(api.send, {
      body: {
        lines: [{ menuItemId: dish.id, qty: 1_000, options: [{ optionId: chosen('Hot').id, qty: 1 }] }],
      },
    })
    const kitchen = await company.owner.call(orderingApi.kitchen, { query: {} })
    const told = kitchen.tickets.flatMap((k) => k.lines).flatMap((l) => l.options.map((o) => o.name))
    expect(told).toContain('Hot')
  })
})
