import { catalogApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** What real menus ask for that moves money or says what may be ordered. */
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
  t.clock.set('2027-01-02T12:00:00+04:00')
  await t.as(company, (ctx) =>
    ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute(),
  )
})

const change = async (id: string, more: Record<string, unknown>) => {
  const { id: _, ...item } = await company.owner.call(catalogApi.getItem, { params: { id } })
  await company.owner.call(catalogApi.updateItem, { params: { id }, body: { ...item, ...more } })
}

const order = async (...menuItemIds: string[]) => {
  const opened = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
  })
  return company.owner.call(orderingApi.addLines, {
    params: { id: opened.id },
    body: {
      lines: menuItemIds.map((menuItemId) => ({ menuItemId, qty: 1_000 })),
      send: false,
      holdCourses: [],
    },
  })
}
const discount = (orderId: string, body: { lineId?: string; kind: 'percent' | 'free'; value?: number }) =>
  company.owner.call(orderingApi.addDiscount, {
    params: { id: orderId },
    body: { reason: 'Regular', ...body },
  })

describe('a dish that takes no discounts', () => {
  it('keeps its price under a percentage rule, a discount on it and one on the whole order', async () => {
    const pizza = menu.items.margherita
    await change(menu.items.latte, { noDiscounts: true })
    const sold = await company.owner.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })
    const usual = sold.items.find((i) => i.id === menu.items.latte)?.priceFils ?? 0
    await company.owner.call(catalogApi.savePriceRule, {
      params: { id: crypto.randomUUID() },
      body: {
        name: 'Half price',
        itemIds: [menu.items.latte],
        sectionIds: [],
        itemTypes: [],
        branchIds: null,
        channels: [],
        areaIds: null,
        guestTags: [],
        schedule: null,
        kind: 'percent_off',
        value: 5_000,
        priority: 1,
      },
    })
    const after = await company.owner.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })
    expect(after.items.find((i) => i.id === menu.items.latte)?.priceFils).toBe(usual)

    const made = await order(menu.items.latte, pizza)
    const latte = made.lines.find((l) => l.menuItemId === menu.items.latte)
    await expect(
      discount(made.id, { lineId: latte?.id ?? '', kind: 'percent', value: 1_000 }),
    ).rejects.toMatchObject({ code: 'no_discounts' })
    const off = await discount(made.id, { kind: 'percent', value: 1_000 })
    const byItem = new Map(off.lines.map((l) => [l.menuItemId, l]))
    expect(byItem.get(menu.items.latte)?.amountFils).toBe(usual)
    const pizzaLine = byItem.get(pizza)
    expect(pizzaLine?.amountFils).toBe(Math.round((pizzaLine?.grossFils ?? 0) * 0.9))
  })

  it('can still be given away when it went wrong', async () => {
    await change(menu.items.latte, { noDiscounts: true })
    const made = await order(menu.items.latte)
    const free = await discount(made.id, { lineId: made.lines[0]?.id ?? '', kind: 'free' })
    expect(free.lines[0]?.amountFils).toBe(0)
  })
})

describe('a dish served from a time of day', () => {
  it('is refused before it and sold from it', async () => {
    await change(menu.items.latte, { noDiscounts: false, servedFrom: '17:00' })
    await expect(order(menu.items.latte)).rejects.toMatchObject({ code: 'sold_out' })
    t.clock.set('2027-01-02T17:00:00+04:00')
    await t.as(company, (ctx) =>
      ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute(),
    )
    expect((await order(menu.items.latte)).lines).toHaveLength(1)
    await change(menu.items.latte, { servedFrom: null })
  })
})

describe('what is said beside a dish and over a section', () => {
  it('stays when a change does not mention it, and travels with a copied menu', async () => {
    await change(menu.items.margherita, { serves: 2, dishNumber: 7 })
    const {
      id: _,
      serves: __,
      dishNumber: ___,
      ...item
    } = await company.owner.call(catalogApi.getItem, {
      params: { id: menu.items.margherita },
    })
    await company.owner.call(catalogApi.updateItem, { params: { id: menu.items.margherita }, body: item })
    const kept = await company.owner.call(catalogApi.getItem, { params: { id: menu.items.margherita } })
    expect([kept.serves, kept.dishNumber]).toEqual([2, 7])

    const before = await company.owner.call(catalogApi.getMenu, { params: { id: menu.menuId } })
    const section = before.sections[0]
    await company.owner.call(catalogApi.updateSection, {
      params: { id: section?.id ?? '' },
      body: { name: 'All', note: 'Made to order', layout: 'grid', featuredItemId: menu.items.margherita },
    })
    const { id } = await company.owner.call(catalogApi.copyMenu, { params: { id: menu.menuId } })
    const copy = await company.owner.call(catalogApi.getMenu, { params: { id } })
    expect(copy.sections[0]).toMatchObject({
      note: 'Made to order',
      layout: 'grid',
      featuredItemId: menu.items.margherita,
    })
    const shown = await company.owner.call(catalogApi.printableMenu, { params: { id } })
    expect(shown.sections[0]).toMatchObject({ note: 'Made to order', layout: 'grid' })
    expect(shown.sections[0]?.items.find((i) => i.id === menu.items.margherita)).toMatchObject({
      serves: 2,
      dishNumber: 7,
    })
  })
})
