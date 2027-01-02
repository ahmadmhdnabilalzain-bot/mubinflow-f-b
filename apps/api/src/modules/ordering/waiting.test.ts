import { orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** Tables that have waited too long to be served or to get their bill (7.2.13). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client & { userId: string }

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  const settings = await company.owner.call(orderingApi.settings)
  await company.owner.call(orderingApi.saveSettings, {
    body: { ...settings, serveWaitMinutes: 25, billWaitMinutes: 8 },
  })
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.as(company, async (ctx) => {
    await ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute()
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ status: 'cancelled', closedAt: ctx.now.toISOString() })
      .execute()
  })
})

const open = async (table: string) => {
  const order = await waiter.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [table] },
  })
  await waiter.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
  })
  return order.id
}
const ticket = async (orderId: string) =>
  (await company.owner.call(orderingApi.kitchen, { query: {} })).tickets.find((k) => k.orderId === orderId)
const serve = async (orderId: string) => {
  const id = (await ticket(orderId))?.id ?? ''
  for (const from of ['new', 'preparing'] as const) {
    await company.owner.call(orderingApi.bumpTicket, { params: { id }, body: { from } })
  }
  await waiter.call(orderingApi.serve, { params: { id: orderId } })
}
const waiting = async (orderId: string) =>
  (await waiter.call(orderingApi.board)).orders.find((o) => o.id === orderId)?.waiting
const alerts = (kind: string) =>
  t.as(company, (ctx) =>
    ctx.tx.selectFrom('platform.notification').select('params').where('kind', '=', kind).execute(),
  )

describe('a table that waits too long', () => {
  it('is marked and raises one alert when its food has not come', async () => {
    // A kitchen that uses its screen: something was bumped to ready before.
    await serve(await open(tables.T1))
    const slow = await open(tables.T2)
    t.clock.advance({ minutes: 24 })
    await t.app.worker.runDueSchedules()
    expect(await waiting(slow)).toBeNull()
    t.clock.advance({ minutes: 2 })
    await t.app.worker.runDueSchedules()
    t.clock.advance({ minutes: 2 })
    await t.app.worker.runDueSchedules()
    expect(await waiting(slow)).toBe('food')
    expect((await alerts('ordering.table_waiting_food')).map((a) => a.params)).toMatchObject([
      { table: 'T2', minutes: 26 },
    ])
    await serve(slow)
    expect(await waiting(slow)).toBeNull()
  })

  it('is marked and raises one alert when it asked for the bill and got nothing', async () => {
    const order = await open(tables.T3)
    await waiter.call(orderingApi.askBill, { params: { id: order } })
    t.clock.advance({ minutes: 9 })
    await t.app.worker.runDueSchedules()
    await t.app.worker.runDueSchedules()
    expect(await waiting(order)).toBe('bill')
    expect(await alerts('ordering.table_waiting_bill')).toHaveLength(1)
  })

  it('says nothing when switched off, and nothing about a practice order', async () => {
    const settings = await company.owner.call(orderingApi.settings)
    await company.owner.call(orderingApi.saveSettings, {
      body: { ...settings, serveWaitMinutes: 0, billWaitMinutes: 0 },
    })
    const order = await open(tables.T4)
    await waiter.call(orderingApi.askBill, { params: { id: order } })
    t.clock.advance({ minutes: 60 })
    await t.app.worker.runDueSchedules()
    expect(await waiting(order)).toBeNull()
    await company.owner.call(orderingApi.saveSettings, { body: settings })

    const before = (await alerts('ordering.table_waiting_bill')).length
    await t.as(company, (ctx) =>
      ctx.tx.updateTable('ordering.guestOrder').set({ practice: true }).where('id', '=', order).execute(),
    )
    await t.app.worker.runDueSchedules()
    expect(await alerts('ordering.table_waiting_bill')).toHaveLength(before)
  })
})
