import { catalogApi, orderingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let kitchen: Client
let waiter: Client
const milk = newId()
const oatDrink = newId()
const beans = newId()
const cup = newId()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  kitchen = await t.person(company, 'kitchen', { name: 'Chef' })
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  for (const [id, name, unit, category] of [
    [milk, 'Milk', 'ml', 'dairy'],
    [oatDrink, 'Oat drink', 'ml', 'dairy'],
    [beans, 'Coffee beans', 'g', 'dry'],
    [cup, 'Paper cup', 'pc', 'packaging'],
  ] as const) {
    await company.owner.call(stockApi.saveIngredient, {
      params: { id },
      body: { name, baseUnit: unit, category },
    })
  }
  await company.owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.latte },
    body: {
      outputQty: 1_000,
      method: 'Pull a double shot\n\nSteam the milk\nPour',
      lines: [
        { ingredientId: beans, qty: 18_000 },
        { ingredientId: milk, qty: 200_000 },
        { ingredientId: cup, qty: 1_000 },
      ],
    },
  })
  await company.owner.call(stockApi.saveRecipe, {
    params: { kind: 'option', id: menu.options.Oat ?? '' },
    body: {
      outputQty: 1_000,
      lines: [
        { ingredientId: milk, qty: 0, mode: 'remove' },
        { ingredientId: oatDrink, qty: 200_000, mode: 'add' },
      ],
    },
  })
  await t.drainEvents()
})
afterAll(() => t.close())

const settings = async (change: Record<string, unknown>) => {
  const now = await company.owner.call(orderingApi.settings)
  await company.owner.call(orderingApi.saveSettings, { body: { ...now, ...change } })
}
const send = async (table: string, lines: { menuItemId: string; qty: number; options?: string[] }[]) => {
  const order = await waiter.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [table] },
  })
  await waiter.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      send: true,
      holdCourses: [],
      lines: lines.map((l) => ({
        menuItemId: l.menuItemId,
        qty: l.qty * 1_000,
        options: (l.options ?? []).map((name) => ({ optionId: menu.options[name] ?? '', qty: 1 })),
      })),
    },
  })
  const board = await kitchen.call(orderingApi.kitchen, { query: {} })
  return { order, board, tickets: board.tickets.filter((k) => k.orderId === order.id) }
}
const card = (id: string | undefined, client = kitchen) =>
  client.call(orderingApi.recipeCard, { params: { id: id ?? '' } })

describe('the recipe card', () => {
  it('is off until the branch switches it on', async () => {
    expect((await kitchen.call(orderingApi.kitchen, { query: {} })).recipeCards).toBe(false)
    await settings({ recipeCards: true })
    expect((await kitchen.call(orderingApi.kitchen, { query: {} })).recipeCards).toBe(true)
  })

  it('gives one portion as it was ordered, with the swap made and no packaging or cost', async () => {
    const { tickets } = await send(tables.T1, [{ menuItemId: menu.items.latte, qty: 2, options: ['Oat'] }])
    const made = await card(tickets[0]?.lines[0]?.id)
    expect(made.ingredients.map((i) => [i.name, i.qty, i.unit]).sort()).toEqual([
      ['Coffee beans', 18_000, 'g'],
      ['Oat drink', 200_000, 'ml'],
    ])
    expect(made.options.map((o) => o.name)).toContain('Oat')
    expect(made.steps).toEqual(['Pull a double shot', 'Steam the milk', 'Pour'])
    expect(JSON.stringify(made)).not.toMatch(/cost/i)
  })

  it('says so when a dish has no recipe, and is not for waiters', async () => {
    const { tickets } = await send(tables.T2, [
      { menuItemId: menu.items.margherita, qty: 1, options: ['Large'] },
    ])
    const line = tickets[0]?.lines[0]?.id
    expect((await card(line)).ingredients).toEqual([])
    await expect(card(line, waiter)).rejects.toMatchObject({ status: 403 })
    await expect(card(newId())).rejects.toMatchObject({ status: 404 })
  })
})

describe('cooking so that a ticket is ready together', () => {
  const times = async (id: string, prepMinutes: number) => {
    const { id: _, ...item } = await company.owner.call(catalogApi.getItem, { params: { id } })
    await company.owner.call(catalogApi.updateItem, {
      params: { id },
      body: { ...item, prepMinutes } as never,
    })
  }
  const of = (tickets: Awaited<ReturnType<typeof send>>['tickets']) =>
    Object.fromEntries(tickets.flatMap((k) => k.lines).map((l) => [l.name, l.startAfterMinutes]))

  it('says nothing until the branch asks for it', async () => {
    await times(menu.items.steak, 18)
    await times(menu.items.margherita, 12)
    const { tickets } = await send(tables.T3, [
      { menuItemId: menu.items.steak, qty: 1 },
      { menuItemId: menu.items.margherita, qty: 1 },
    ])
    expect(Object.values(of(tickets))).toEqual([null, null])
  })

  it('has the longest started first, and counts from when the kitchen starts', async () => {
    await settings({ cookTogether: true })
    const board = await kitchen.call(orderingApi.kitchen, { query: {} })
    const ticket = board.tickets.find((k) => k.lines.length === 2)
    expect(of(ticket ? [ticket] : [])).toEqual({ 'Steak by weight': 0, Margherita: 6 })
    expect(ticket?.startedAt).toBeNull()
    await kitchen.call(orderingApi.bumpTicket, { params: { id: ticket?.id ?? '' }, body: { from: 'new' } })
    const started = (await kitchen.call(orderingApi.kitchen, { query: {} })).tickets.find(
      (k) => k.id === ticket?.id,
    )
    expect(started?.startedAt).toBe(t.clock.now().toISOString())
  })
})
