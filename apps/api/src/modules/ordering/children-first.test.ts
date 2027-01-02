import { catalogApi, guestOrderingApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter')
  // The margherita is the children's dish of this house.
  const { id: _, ...item } = await company.owner.call(catalogApi.getItem, {
    params: { id: menu.items.margherita },
  })
  await company.owner.call(catalogApi.updateItem, {
    params: { id: menu.items.margherita },
    body: { ...item, forChildren: true } as never,
  })
})
afterAll(() => t.close())

const line = (menuItemId: string, options: string[] = []) => ({
  menuItemId,
  qty: 1_000,
  options: options.map((name) => ({ optionId: menu.options[name] ?? '', qty: 1 })),
})
const family = () => [
  { menuItemId: menu.items.steak, qty: 400_000, options: [] },
  line(menu.items.margherita, ['Regular']),
  line(menu.items.latte, ['Full fat']),
]

async function send(table: string | null) {
  const order = await waiter.call(orderingApi.openOrder, {
    body: table ? { channel: 'waiter', tableIds: [table] } : { channel: 'takeaway' },
  })
  await waiter.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { send: true, holdCourses: [], lines: family() },
  })
  return order.id
}
const ticketsOf = async (orderId: string) => {
  const board = await company.owner.call(orderingApi.kitchen, { query: {} })
  return Object.fromEntries(
    board.tickets
      .filter((k) => k.orderId === orderId)
      .flatMap((k) => k.lines.map((l) => [l.name, `${k.state}${k.forChildren ? ' child' : ''}`])),
  )
}
const settings = async (change: Record<string, unknown>) => {
  const now = await company.owner.call(orderingApi.settings)
  await company.owner.call(orderingApi.saveSettings, { body: { ...now, ...change } })
}

describe('children’s food first', () => {
  it('sends the child’s dish at once and the rest of the food a few minutes later, drinks never', async () => {
    const order = await send(tables.T1)
    const now = await ticketsOf(order)
    expect(now.Margherita).toBe('new child')
    expect(now['Steak by weight']).toBe('held')
    // Latte is coffee: nobody waits for a drink.
    expect(now.Latte).toBe('new')
    const board = await company.owner.call(orderingApi.kitchen, { query: {} })
    expect(board.tickets[0]).toMatchObject({ forChildren: true, rush: true })

    t.clock.advance({ minutes: 4 })
    await t.app.worker.runDueSchedules()
    expect((await ticketsOf(order))['Steak by weight']).toBe('held')
    t.clock.advance({ minutes: 1 })
    await t.app.worker.runDueSchedules()
    expect((await ticketsOf(order))['Steak by weight']).toBe('new')
  })

  it('keeps nothing back for a takeaway, which leaves in one bag', async () => {
    const now = await ticketsOf(await send(null))
    expect(now).toMatchObject({ Margherita: 'new child', 'Steak by weight': 'new' })
  })

  it('marks the child’s dish but keeps nothing back with no minutes, and does neither when off', async () => {
    await settings({ childrenHeadStartMinutes: 0 })
    expect(await ticketsOf(await send(tables.T2))).toMatchObject({
      Margherita: 'new child',
      'Steak by weight': 'new',
    })
    await settings({ childrenFirst: false, childrenHeadStartMinutes: 5 })
    expect(await ticketsOf(await send(tables.T3))).toMatchObject({
      Margherita: 'new',
      'Steak by weight': 'new',
    })
  })

  it('tells the guest’s phone which dishes are on the children’s menu', async () => {
    const phone = await phoneAt(t, company, tables.T4)
    const page = await phone.call(guestOrderingApi.menu, { query: {} })
    const marked = page.items.filter((i) => i.forChildren).map((i) => i.name)
    expect(marked).toEqual(['Margherita'])
  })
})
