import { type OrderLineRequest, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** What staff do during service beyond taking an order. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client & { userId: string }
let kitchen: Client & { userId: string }

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  kitchen = await t.person(company, 'kitchen', { name: 'Chef' })
  await t.drainEvents()
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.as(company, async (ctx) => {
    await ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute()
  })
})

const line = (menuItemId: string, extra: Partial<OrderLineRequest> = {}): OrderLineRequest => ({
  menuItemId,
  qty: 1_000,
  ...extra,
})
const open = (table: string) =>
  waiter.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [table] } })
const add = (orderId: string, lines: OrderLineRequest[], holdCourses: number[] = []) =>
  waiter.call(orderingApi.addLines, { params: { id: orderId }, body: { lines, send: true, holdCourses } })
const ticketsOf = async (orderId: string) =>
  (await kitchen.call(orderingApi.kitchen, { query: {} })).tickets.filter((k) => k.orderId === orderId)

describe('courses (7.2.4)', () => {
  it('rushes what is already with the kitchen, held courses included', async () => {
    const order = await open(tables.T1)
    await add(
      order.id,
      [line(menu.items.margherita, { course: 1 }), line(menu.items.margherita, { course: 2 })],
      [2],
    )
    await waiter.call(orderingApi.rush, { params: { id: order.id } })
    expect((await ticketsOf(order.id)).map((k) => [k.course, k.rush])).toEqual([
      [1, true],
      [2, true],
    ])
    const log = await company.owner.call(orderingApi.historyDetail, { params: { id: order.id } })
    expect(log.log.map((l) => l.action)).toContain('ordering.rushed')
  })

  it('says there is nothing to rush when everything is out', async () => {
    const order = await open(tables.T2)
    await expect(waiter.call(orderingApi.rush, { params: { id: order.id } })).rejects.toMatchObject({
      code: 'nothing_to_rush',
    })
  })
})
