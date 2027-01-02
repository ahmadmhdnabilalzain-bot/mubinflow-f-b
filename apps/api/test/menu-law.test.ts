import { catalogApi, orderingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { ALLERGEN_RULES } from '@mubinflow/uae-rules'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const open = async (branch: Parameters<TestApp['company']>[0] = {}) => {
  const company = await t.company(branch)
  const menu = await seedMenu(t, company)
  await t.drainEvents()
  return { company, menu }
}
const dish = (c: TestCompany, id: string) => c.owner.call(catalogApi.getItem, { params: { id } })
const change = async (c: TestCompany, id: string, values: object) => {
  const { status: _, placements: __, ...item } = await dish(c, id)
  await c.owner.call(catalogApi.updateItem, { params: { id }, body: { ...item, ...values } as never })
}
const problems = async (c: TestCompany, menu: SeededMenu) =>
  (await c.owner.call(catalogApi.checkMenu, { params: { id: menu.menuId } })).map((p) => p.code)

describe('allergens', () => {
  it('are fourteen, nine of them confirmed as mandatory', async () => {
    const { company } = await open()
    const rules = await company.owner.call(catalogApi.allergenRules)
    expect(rules.mandatory).toHaveLength(9)
    expect(rules.mandatory).toContain('sesame')
    expect(rules.other.sort()).toEqual(['celery', 'lupin', 'molluscs', 'mustard', 'sulphites'])
    expect(ALLERGEN_RULES.lupin.confidence).toBe('unclear')
  })
})

describe('calorie evidence in Dubai', () => {
  it('is asked for once a figure is shown', async () => {
    const { company, menu } = await open()
    const latte = menu.items.latte ?? ''
    expect(await problems(company, menu)).not.toContain('missing_calorie_evidence')
    await change(company, latte, { calories: 190 })
    expect(await problems(company, menu)).toContain('missing_calorie_evidence')
  })
})

describe('healthy choices in Abu Dhabi hotels', () => {
  it('count the children’s dishes, ask for approval, and lose it when the recipe changes', async () => {
    const { company, menu } = await open({ emirate: 'AUH', insideHotel: true })
    const latte = menu.items.latte ?? ''
    await change(company, latte, { forChildren: true, calories: 100 })
    expect(await problems(company, menu)).toContain('kids_healthy_share')
    await change(company, latte, { diets: ['healthy'] })
    expect(await problems(company, menu)).not.toContain('kids_healthy_share')
    expect(await problems(company, menu)).toContain('healthy_not_approved')
    await change(company, latte, { healthyApproval: { on: '2026-12-01', reference: 'A-1' } })
    expect(await problems(company, menu)).not.toContain('healthy_not_approved')
    const printed = async () =>
      (await company.owner.call(catalogApi.printableMenu, { params: { id: menu.menuId } })).sections
        .flatMap((s) => s.items)
        .find((i) => i.id === latte)
    expect(await printed()).toMatchObject({ healthyApproved: true })

    const { id: milk } = await company.owner.call(stockApi.saveIngredient, {
      params: { id: newId() },
      body: { name: 'Milk', category: 'dairy', baseUnit: 'ml' },
    })
    await company.owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: latte },
      body: { outputQty: 1_000, lines: [{ ingredientId: milk, qty: 200_000 }] },
    })
    expect((await dish(company, latte)).healthyApproval).toBeNull()
    expect(await printed()).not.toHaveProperty('healthyApproved')
  })

  it('refuse publishing only when the owner asks to be held to it', async () => {
    const { company, menu } = await open({ emirate: 'AUH', insideHotel: true })
    const severity = async () =>
      (await company.owner.call(catalogApi.checkMenu, { params: { id: menu.menuId } })).find(
        (p) => p.code === 'no_healthy_option',
      )?.severity
    expect(await severity()).toBe('warning')
    const style = await company.owner.call(catalogApi.menuStyle)
    await company.owner.call(catalogApi.saveMenuStyle, { body: { ...style, holdHealthyRule: true } })
    expect(await severity()).toBe('error')
  })
})

describe('Nutri-Mark', () => {
  it('is kept and printed only where given', async () => {
    const { company, menu } = await open()
    const latte = menu.items.latte ?? ''
    await change(company, latte, { nutriMark: 'b' })
    // Saving without saying keeps it.
    await change(company, latte, { nutriMark: undefined })
    const sold = (await company.owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })).items
    expect(sold.find((i) => i.id === latte)?.nutriMark).toBe('b')
    expect(sold.filter((i) => i.nutriMark)).toHaveLength(1)
  })
})

describe('a station kept for pork', () => {
  it('gets every dish with pork, and nothing else', async () => {
    const { company, menu } = await open({ venueTypes: ['restaurant'], insideHotel: true, emirate: 'AUH' })
    const owner = company.owner
    const [main, pork] = [newId(), newId()]
    await owner.call(orderingApi.saveStation, {
      params: { id: main },
      body: { name: 'Main', areas: ['coffee', 'kitchen', 'bar'] },
    })
    await owner.call(orderingApi.saveStation, {
      params: { id: pork },
      body: { name: 'Pork bench', takesPork: true },
    })
    const latte = menu.items.latte ?? ''
    const pizza = menu.items.margherita ?? ''
    await change(company, pizza, { containsPork: true })
    const order = await owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const view = await owner.call(orderingApi.order, { params: { id: order.id } })
    const pizzaItem = (
      await owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })
    ).items.find((i) => i.id === pizza)
    const size = pizzaItem?.groups.find((g) => g.kind === 'size')?.options[0]?.id ?? ''
    await owner.call(orderingApi.addLines, {
      params: { id: view.id },
      body: {
        lines: [
          { menuItemId: pizza, qty: 1_000, options: [{ optionId: size, qty: 1 }] },
          {
            menuItemId: latte,
            qty: 1_000,
            options: [
              {
                optionId:
                  (await owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })).items.find(
                    (i) => i.id === latte,
                  )?.groups[0]?.options[0]?.id ?? '',
                qty: 1,
              },
            ],
          },
        ],
        send: true,
      },
    })
    const { tickets } = await owner.call(orderingApi.kitchen, { query: {} })
    const at = (station: string) =>
      tickets.filter((ticket) => ticket.stationId === station).flatMap((x) => x.lines.map((l) => l.name))
    expect(at(pork)).toHaveLength(1)
    expect(at(main)).toHaveLength(1)
    expect(at(pork)).not.toEqual(at(main))
  })
})
