import { type OrderLineRequest, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { kitchenBoard, pickupBoard } from './application/kitchen.ts'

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

const line = (menuItemId: string, extra: Partial<OrderLineRequest> = {}): OrderLineRequest => ({
  menuItemId,
  qty: 1_000,
  ...extra,
})
const add = (orderId: string, lines: OrderLineRequest[]) =>
  waiter.call(orderingApi.addLines, { params: { id: orderId }, body: { lines, send: true } })
const board = () => kitchen.call(orderingApi.kitchen, { query: {} })
const ticketsOf = async (orderId: string) => (await board()).tickets.filter((k) => k.orderId === orderId)

describe('a pre-order for another day (A1)', () => {
  it('is on the kitchen screen when its time comes, and on the pickup screen', async () => {
    t.clock.set('2027-01-04T10:00:00+04:00')
    const order = await waiter.call(orderingApi.openOrder, {
      body: { channel: 'phone', customerName: 'Mona', dueAt: '2027-01-06T19:00:00+04:00' },
    })
    await add(order.id, [line(menu.items.margherita)])
    // Two days ahead is not today's work.
    expect(await ticketsOf(order.id)).toHaveLength(0)
    // Days later nobody's sign-in is still good, so the screens are read directly.
    const screen = () => t.as(company, (ctx) => kitchenBoard(ctx))
    const mine = async () => (await screen()).tickets.filter((k) => k.orderId === order.id)
    t.clock.set('2027-01-06T08:00:00+04:00')
    expect(await mine()).toMatchObject([{ state: 'held', dueAt: '2027-01-06T15:00:00.000Z' }])
    t.clock.set('2027-01-06T18:41:00+04:00')
    await t.app.worker.runDueSchedules()
    expect(await mine()).toMatchObject([{ state: 'new' }])
    expect((await t.as(company, (ctx) => pickupBoard(ctx))).preparing).toContain(order.number)
    t.clock.set('2027-01-04T10:00:00+04:00')
  })
})

describe('the same basket sent again (E1)', () => {
  const key = () => crypto.randomUUID()

  it('is taken once, also without the same request key', async () => {
    const order = await waiter.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1] },
    })
    const lines = [line(menu.items.latte, { key: key() }), line(menu.items.margherita, { key: key() })]
    await add(order.id, lines)
    expect((await add(order.id, lines)).lines).toHaveLength(2)
    expect(await ticketsOf(order.id)).toHaveLength(1)
  })

  it('adds only what was tapped since', async () => {
    const order = await waiter.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T2] },
    })
    const latte = line(menu.items.latte, { key: key() })
    await add(order.id, [latte])
    // The answer was lost; the waiter taps one more latte and a pizza and sends again.
    const view = await add(order.id, [{ ...latte, qty: 2_000 }, line(menu.items.margherita, { key: key() })])
    expect(view.lines.map((l) => [l.name, l.qty, l.state])).toEqual([
      ['Latte', 1_000, 'sent'],
      ['Latte', 1_000, 'sent'],
      ['Margherita', 1_000, 'sent'],
    ])
  })
})

describe('something ordered after the bill was shown (A7)', () => {
  const shown = async (table: string) => {
    const order = await waiter.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [table] },
    })
    const view = await add(order.id, [line(menu.items.latte)])
    await waiter.call(orderingApi.printBill, { params: { id: view.checks[0]?.id ?? '' } })
    await waiter.call(orderingApi.askBill, { params: { id: order.id } })
    return order.id
  }

  it('is flagged when the last round is repeated, and the table is not waiting to pay', async () => {
    const id = await shown(tables.T3)
    const view = await waiter.call(orderingApi.repeatRound, { params: { id }, body: {} })
    expect(view).toMatchObject({ changedAfterBill: true, billAskedAt: null })
  })
})
