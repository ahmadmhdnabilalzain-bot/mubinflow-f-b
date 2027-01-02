import { guestsApi, type OrderLineRequest, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { applyPayment } from './index.ts'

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

describe('what a table is up to (7.2.2)', () => {
  const board = () => waiter.call(orderingApi.board)
  const stateOf = async (orderId: string) => (await board()).orders.find((o) => o.id === orderId)?.state

  it('says when all the food has reached them', async () => {
    const order = await open(tables.T3)
    await add(order.id, [line(menu.items.latte)])
    expect(await stateOf(order.id)).toBe('ordered')
    const [ticket] = await ticketsOf(order.id)
    for (const from of ['new', 'preparing'] as const) {
      await kitchen.call(orderingApi.bumpTicket, { params: { id: ticket?.id ?? '' }, body: { from } })
    }
    await waiter.call(orderingApi.serve, { params: { id: order.id } })
    expect(await stateOf(order.id)).toBe('served')
  })

  it('asks for a paid table to be cleared, until somebody did or new guests sit down', async () => {
    const pay = async (table: string) => {
      const order = await open(table)
      const view = await add(order.id, [line(menu.items.latte)])
      const check = view.checks[0]
      await t.as(company, (ctx) =>
        applyPayment(ctx, check?.id ?? '', {
          paymentId: crypto.randomUUID(),
          method: 'card',
          amountFils: check?.openFils ?? 0,
          tipFils: 0,
        }),
      )
    }
    await pay(tables.T4)
    await pay(tables.T5)
    expect((await board()).toClear.sort()).toEqual([tables.T4, tables.T5].sort())
    await waiter.call(orderingApi.tableCleared, { params: { id: tables.T4 } })
    await open(tables.T5)
    expect((await board()).toClear).toEqual([])
  })
})

describe('seats (7.2.5)', () => {
  it('moves a sent dish to another seat, on the ticket and on a split by seat', async () => {
    const order = await open(tables.T6)
    const view = await add(order.id, [
      line(menu.items.latte, { seat: 1 }),
      line(menu.items.margherita, { seat: 1 }),
    ])
    const latte = view.lines[0]?.id ?? ''
    const moved = await waiter.call(orderingApi.setSeat, { params: { id: latte }, body: { seat: 2 } })
    expect(moved.lines.map((l) => l.seat)).toEqual([2, 1])
    expect((await ticketsOf(order.id))[0]?.lines.map((l) => l.seat)).toEqual([2, 1])
    const split = await waiter.call(orderingApi.split, { params: { id: order.id }, body: { by: 'seat' } })
    expect(split.checks.map((c) => c.totals.totalFils).sort()).toEqual([2_000, 4_500])
  })
})

describe('the pass (7.6.4)', () => {
  it('keeps ready food in front of the expeditor until it is handed out, and counts what is still to make', async () => {
    const order = await open(tables.B1)
    const board = () => kitchen.call(orderingApi.kitchen, { query: {} })
    const allDay = async () => (await board()).allDay.find((a) => a.name === 'Latte')?.qty ?? 0
    // Other tables' drinks are on the count too.
    const before = await allDay()
    await add(order.id, [line(menu.items.latte, { qty: 3_000 }), line(menu.items.margherita)])
    expect(await allDay()).toBe(before + 3_000)
    const [ticket] = await ticketsOf(order.id)
    for (const from of ['new', 'preparing'] as const) {
      await kitchen.call(orderingApi.bumpTicket, { params: { id: ticket?.id ?? '' }, body: { from } })
    }
    expect(await allDay()).toBe(before)
    expect((await board()).toHandOut.map((k) => k.id)).toContain(ticket?.id)
    await waiter.call(orderingApi.serve, { params: { id: order.id } })
    expect((await board()).toHandOut.map((k) => k.id)).not.toContain(ticket?.id)
  })
})

describe('a price changed by hand (7.5.2)', () => {
  it('needs a manager, keeps the old price on record and changes the bill', async () => {
    const order = await open(tables.T1)
    const view = await add(order.id, [line(menu.items.latte, { qty: 2_000 })])
    const params = { id: view.lines[0]?.id ?? '' }
    const body = { unitPriceFils: 1_500, reason: 'Menu card showed 15' }
    await expect(waiter.call(orderingApi.setPrice, { params, body })).rejects.toMatchObject({ status: 403 })
    const after = await company.owner.call(orderingApi.setPrice, { params, body })
    expect(after.lines[0]).toMatchObject({ unitPriceFils: 1_500, grossFils: 3_000 })
    expect(after.totals.totalFils).toBe(3_000)
    const log = await company.owner.call(orderingApi.historyDetail, { params: { id: order.id } })
    expect(log.log.find((l) => l.action === 'ordering.price_changed')?.details).toMatchObject({
      fromFils: 2_000,
      toFils: 1_500,
      reason: 'Menu card showed 15',
    })
  })
})

describe('a regular’s usual (7.1.7)', () => {
  it('puts what they had last time on the order, unsent', async () => {
    const guest = await company.owner.call(guestsApi.create, {
      body: { name: 'Huda', phones: ['0501234567'] },
    })
    const visit = async (table: string) => {
      const order = await open(table)
      await waiter.call(orderingApi.attachGuest, { params: { id: order.id }, body: { guestId: guest.id } })
      return order.id
    }
    const first = await visit(tables.T2)
    await expect(
      waiter.call(orderingApi.repeatLastVisit, { params: { id: first }, body: {} }),
    ).rejects.toMatchObject({ code: 'nothing_to_repeat' })
    await add(first, [line(menu.items.latte, { qty: 2_000 })])
    await t.as(company, (ctx) =>
      ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute(),
    )
    const second = await visit(tables.T3)
    const view = await waiter.call(orderingApi.repeatLastVisit, { params: { id: second }, body: {} })
    expect(view.lines.map((l) => [l.name, l.qty, l.state])).toEqual([['Latte', 2_000, 'draft']])
  })
})

describe('long stays (7.2.12)', () => {
  it('marks a table that has sat past the branch’s limit', async () => {
    const settings = await company.owner.call(orderingApi.settings)
    await company.owner.call(orderingApi.saveSettings, { body: { ...settings, tableMinutes: 90 } })
    const order = await open(tables.T4)
    const over = async () =>
      (await waiter.call(orderingApi.board)).orders.find((o) => o.id === order.id)?.overTime
    expect(await over()).toBe(false)
    t.clock.advance({ minutes: 91 })
    expect(await over()).toBe(true)
    await company.owner.call(orderingApi.saveSettings, { body: settings })
  })
})

describe('open price (7.1.6)', () => {
  it('charges what was typed at the till, and refuses a dish without it', async () => {
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('catalog.item')
        .set({ soldBy: 'open' })
        .where('id', '=', menu.items.mojito)
        .execute(),
    )
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('catalog.item')
        .set({ containsAlcohol: false, type: 'drink', minAge: null })
        .where('id', '=', menu.items.mojito)
        .execute(),
    )
    const order = await open(tables.T5)
    await expect(add(order.id, [line(menu.items.mojito)])).rejects.toMatchObject({ status: 409 })
    const view = await add(order.id, [line(menu.items.mojito, { openPriceFils: 12_345 })])
    expect(view.lines[0]).toMatchObject({ unitPriceFils: 12_345, grossFils: 12_345, soldBy: 'open' })
  })
})
