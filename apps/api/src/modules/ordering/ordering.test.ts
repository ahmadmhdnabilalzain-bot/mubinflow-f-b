import {
  catalogApi,
  complianceApi,
  identityApi,
  type OrderGuest,
  type OrderLineRequest,
  orderingApi,
  peopleApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { applyPayment, placeGuestOrder } from './index.ts'

const guests = new Map<string, OrderGuest>()
vi.mock('../guests/index.ts', async (original) => ({
  ...(await original<typeof import('../guests/index.ts')>()),
  guestForOrder: async (_ctx: unknown, id: string) => guests.get(id) ?? null,
}))

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client & { userId: string }
let manager: Client & { userId: string }
let kitchen: Client & { userId: string }

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true })
  await company.owner.call(complianceApi.saveServing, { body: { alcoholSelfOrder: 'allow' } })
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  manager = await t.person(company, 'manager', { name: 'Omar', pin: '4321' })
  kitchen = await t.person(company, 'kitchen', { name: 'Chef' })
  await t.drainEvents()
})
afterAll(() => t.close())
beforeEach(async () => {
  guests.clear()
  await t.drainEvents()
  // Every test starts with free tables.
  await t.as(company, (ctx) =>
    ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute(),
  )
})

const item = (
  menuItemId: string,
  qty = 1,
  extra: Omit<Partial<OrderLineRequest>, 'qty'> = {},
): OrderLineRequest => ({
  menuItemId,
  qty: qty * 1_000,
  ...extra,
})
const opt = (name: string) => ({ optionId: menu.options[name] ?? '', qty: 1 })

const open = (tableIds: string[], client: Client = waiter) =>
  client.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds } })
const add = (
  orderId: string,
  lines: OrderLineRequest[],
  client: Client = waiter,
  send = true,
  holdCourses: number[] = [],
) => client.call(orderingApi.addLines, { params: { id: orderId }, body: { lines, send, holdCourses } })
const get = (orderId: string) => waiter.call(orderingApi.order, { params: { id: orderId } })
const board = () => kitchen.call(orderingApi.kitchen, { query: {} })
const ticketsOf = async (orderId: string) => (await board()).tickets.filter((k) => k.orderId === orderId)
const approval = async (permission: string) =>
  (await waiter.call(identityApi.approve, { body: { pin: '4321', permission, branchId: company.branchId } }))
    .approvalToken

/** The waiter has seen an ID: alcohol may be sent to this order. */
const idSeen = (orderId: string) =>
  waiter.call(orderingApi.idCheck, {
    params: { id: orderId },
    body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
  })

const events = async (type: string, orderId: string) =>
  (
    await t.as(company, (ctx) =>
      ctx.tx.selectFrom('platform.event').select('payload').where('type', '=', type).orderBy('id').execute(),
    )
  )
    .map((e) => e.payload as Record<string, unknown>)
    .filter((p) => p.orderId === orderId)

const pay = (checkId: string, amountFils: number, paymentId = crypto.randomUUID(), extra = {}) =>
  t.as(company, (ctx) =>
    applyPayment(ctx, checkId, { paymentId, method: 'card', amountFils, tipFils: 0 }, extra),
  )
const invoices = (orderId: string) =>
  t.as(company, (ctx) =>
    ctx.tx.selectFrom('tax.invoice').selectAll().where('orderId', '=', orderId).orderBy('number').execute(),
  )

describe('opening orders', () => {
  it('gives one order when two phones open the same table at the same moment', async () => {
    const orders = await Promise.all([open([tables.T1]), open([tables.T1], manager), open([tables.T1])])
    expect(new Set(orders.map((o) => o.id)).size).toBe(1)
    expect(await events('ordering.order_opened', orders[0]?.id ?? '')).toHaveLength(1)
  })

  it('numbers orders from 1 each business day, which ends at the closing hour', async () => {
    t.clock.set('2027-01-02T23:00:00+04:00')
    const first = await open([tables.T1])
    t.clock.set('2027-01-03T02:00:00+04:00')
    const afterMidnight = await open([tables.T2])
    t.clock.set('2027-01-03T12:00:00+04:00')
    const nextDay = await open([tables.T3])
    expect([first.number, afterMidnight.number, nextDay.number]).toEqual([1, 2, 1])
    expect(afterMidnight.businessDay).toBe('2027-01-02')
  })

  it('refuses a table of another branch and an order of another company', async () => {
    const rival = await t.company()
    const theirs = await seedTables(t, rival)
    await expect(open([theirs.T1])).rejects.toMatchObject({ code: 'unknown_table' })
    const order = await open([tables.T1])
    await expect(rival.owner.call(orderingApi.order, { params: { id: order.id } })).rejects.toMatchObject({
      status: 404,
    })
    const second = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    await expect(
      company.owner.call(orderingApi.order, { params: { id: order.id }, branchId: second.id }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      company.owner.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [item(menu.items.latte)] },
        branchId: second.id,
      }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('does not let the kitchen take orders', async () => {
    await expect(open([tables.T1], kitchen)).rejects.toMatchObject({ status: 403 })
  })
})

describe('sending to the kitchen', () => {
  it('needs no setup: one ticket per course in one kitchen, and stock is told what was sold', async () => {
    const order = await open([tables.T1])
    await add(order.id, [
      item(menu.items.latte, 2),
      item(menu.items.margherita, 1, { course: 2, options: [opt('Large')] }),
    ])
    const tickets = await ticketsOf(order.id)
    expect(tickets.map((k) => [k.course, k.state, k.stationId, k.tableNames])).toEqual([
      [0, 'new', null, ['T1']],
      [2, 'new', null, ['T1']],
    ])
    const [sent] = await events('ordering.lines_sent', order.id)
    expect(sent?.lines).toMatchObject([
      { menuItemId: menu.items.latte, qty: 2_000, options: [{ optionId: menu.options['Full fat'] }] },
      { menuItemId: menu.items.margherita, qty: 1_000 },
    ])
  })

  it('splits tickets by station and sends each dish of a set to its own', async () => {
    const branch = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Stations', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    const owner = company.owner
    const save = (name: string, areas: ('pizza' | 'bar' | 'coffee')[]) =>
      owner.call(orderingApi.saveStation, {
        params: { id: crypto.randomUUID() },
        body: { name, areas },
        branchId: branch.id,
      })
    await save('Oven', ['pizza', 'bar'])
    await save('Bar', ['bar', 'coffee'])
    const stations = await owner.call(orderingApi.stations, { branchId: branch.id })
    expect(stations.map((s) => s.areas)).toEqual([['pizza'], ['bar', 'coffee']])

    const order = await owner.call(orderingApi.openOrder, {
      body: { channel: 'takeaway', customerName: 'Ali' },
      branchId: branch.id,
    })
    const choices = [
      { stepId: menu.steps.main, menuItemId: menu.items.margherita, options: [] },
      { stepId: menu.steps.drink, menuItemId: menu.items.latte, options: [opt('Oat')] },
    ]
    await owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [item(menu.items.lunch, 1, { choices })], send: true },
      branchId: branch.id,
    })
    const kds = await owner.call(orderingApi.kitchen, { query: {}, branchId: branch.id })
    expect(kds.tickets.map((k) => [k.stationName, k.lines.map((l) => [l.name, l.setName])])).toEqual([
      ['Oven', [['Margherita', 'Lunch set']]],
      ['Bar', [['Latte', 'Lunch set']]],
    ])
    const [sent] = await events('ordering.lines_sent', order.id)
    expect(((sent?.lines ?? []) as { menuItemId: string }[]).map((l) => l.menuItemId)).toEqual([
      menu.items.lunch,
      menu.items.margherita,
      menu.items.latte,
    ])
  })

  it('holds a course until it is fired, by hand or by timer', async () => {
    const order = await open([tables.T1])
    await add(
      order.id,
      [item(menu.items.margherita, 1, { course: 1 }), item(menu.items.margherita, 1, { course: 2 })],
      waiter,
      true,
      [2],
    )
    const held = (await ticketsOf(order.id)).find((k) => k.course === 2)
    expect(held).toMatchObject({ state: 'held', firedAt: null })
    await expect(
      kitchen.call(orderingApi.bumpTicket, { params: { id: held?.id ?? '' }, body: { from: 'held' } }),
    ).rejects.toMatchObject({ code: 'ticket_held' })

    await waiter.call(orderingApi.fire, { params: { id: order.id }, body: { course: 2, inMinutes: 10 } })
    await t.app.worker.runDueSchedules()
    expect((await ticketsOf(order.id)).find((k) => k.course === 2)?.state).toBe('held')
    t.clock.advance({ minutes: 11 })
    await t.app.worker.runDueSchedules()
    expect((await ticketsOf(order.id)).find((k) => k.course === 2)?.state).toBe('new')
    await expect(waiter.call(orderingApi.fire, { params: { id: order.id }, body: {} })).rejects.toMatchObject(
      { code: 'nothing_held' },
    )
  })

  it('keeps a pre-order back until it is time to cook it', async () => {
    t.clock.set('2027-01-04T12:00:00+04:00')
    const order = await waiter.call(orderingApi.openOrder, {
      body: { channel: 'phone', customerName: 'Mona', dueAt: '2027-01-04T14:00:00+04:00' },
    })
    await add(order.id, [item(menu.items.margherita)])
    expect((await ticketsOf(order.id))[0]).toMatchObject({ state: 'held' })
    t.clock.set('2027-01-04T13:41:00+04:00')
    await t.app.worker.runDueSchedules()
    expect((await ticketsOf(order.id))[0]).toMatchObject({ state: 'new' })
  })

  it('offers the twenty tickets finished last to bring back, the newest first', async () => {
    const numbers: number[] = []
    for (let i = 0; i < 23; i++) {
      const order = await waiter.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
      await add(order.id, [item(menu.items.latte)])
      const [ticket] = await ticketsOf(order.id)
      const params = { id: ticket?.id ?? '' }
      t.clock.advance({ seconds: 1 })
      await kitchen.call(orderingApi.bumpTicket, { params, body: { from: 'new' } })
      await kitchen.call(orderingApi.bumpTicket, { params, body: { from: 'preparing' } })
      numbers.push(order.number)
    }
    expect((await board()).done.map((k) => k.orderNumber)).toEqual(numbers.toReversed().slice(0, 20))
  })

  it('bumps once however many screens tap, reports ready, and can be recalled', async () => {
    const order = await open([tables.T1])
    await add(order.id, [item(menu.items.margherita), item(menu.items.latte)])
    const [ticket] = await ticketsOf(order.id)
    const id = ticket?.id ?? ''
    const bump = (from: 'new' | 'preparing' | 'ready', client: Client = kitchen) =>
      client.call(orderingApi.bumpTicket, { params: { id }, body: { from } })
    await expect(bump('new', waiter)).rejects.toMatchObject({ status: 403 })
    await Promise.all([bump('new'), bump('new')])
    expect((await ticketsOf(order.id))[0]?.state).toBe('preparing')

    const [one, two] = ticket?.lines ?? []
    await kitchen.call(orderingApi.bumpLine, { params: { id: one?.id ?? '' }, body: { ready: true } })
    expect(await events('ordering.lines_ready', order.id)).toHaveLength(1)
    expect((await get(order.id)).lines.map((l) => l.kitchen)).toEqual(['ready', 'preparing'])
    await kitchen.call(orderingApi.bumpLine, { params: { id: two?.id ?? '' }, body: { ready: true } })
    expect((await board()).done.map((k) => k.id)).toContain(id)
    const state = (await waiter.call(orderingApi.board)).orders.find((o) => o.id === order.id)?.state
    expect(state).toBe('food_ready')

    await kitchen.call(orderingApi.recallTicket, { params: { id } })
    expect((await ticketsOf(order.id))[0]).toMatchObject({ state: 'preparing', recalled: true })
    await bump('preparing')
    await bump('ready', waiter)
    expect((await get(order.id)).lines.map((l) => l.kitchen)).toEqual(['served', 'served'])
  })

  it('marks food late against the dish’s own time', async () => {
    const order = await open([tables.T1])
    await add(order.id, [item(menu.items.latte)])
    t.clock.advance({ minutes: 16 })
    expect((await waiter.call(orderingApi.board)).orders.find((o) => o.id === order.id)?.late).toBe(true)
    const [ticket] = await ticketsOf(order.id)
    expect(Date.parse(ticket?.dueBy ?? '')).toBeLessThan(t.clock.now().getTime())
  })
})

const nutGuest = (id: string): OrderGuest => ({
  id,
  name: 'Layla',
  regularNumber: '7',
  vip: false,
  visits: 3,
  allergies: [{ allergen: 'tree_nuts', note: null }],
  avoids: ['onion', 'tomato'],
  note: null,
  blocked: false,
})

describe('allergies and wishes', () => {
  it('stops an allergen until a person confirms, logs it and prints it on the ticket', async () => {
    const order = await open([tables.T1])
    await waiter.call(orderingApi.updateOrder, {
      params: { id: order.id },
      body: { allergies: ['tree_nuts'] },
    })
    const pesto = item(menu.items.margherita, 1, { options: [opt('Cashew pesto')] })
    await expect(add(order.id, [item(menu.items.latte), pesto])).rejects.toMatchObject({
      code: 'allergy',
      details: { lines: [{ name: 'Margherita', allergens: ['tree_nuts'] }] },
    })
    expect((await get(order.id)).lines).toHaveLength(0)
    const after = await add(order.id, [{ ...pesto, confirmAllergy: true }])
    expect(after.lines[0]).toMatchObject({ allergyConflicts: ['tree_nuts'], allergyConfirmedBy: 'Sara' })
    const [ticket] = await ticketsOf(order.id)
    expect(ticket?.allergies).toEqual(['tree_nuts'])
    expect(ticket?.lines[0]).toMatchObject({
      allergyConflicts: ['tree_nuts'],
      allergyConfirmedBy: 'Sara',
    })
    const detail = await company.owner.call(orderingApi.historyDetail, { params: { id: order.id } })
    expect(detail.log.map((l) => l.action)).toContain('ordering.allergy_confirmed')
  })

  it('asks again before sending when the allergy was told after the items', async () => {
    const order = await open([tables.T1])
    await add(order.id, [item(menu.items.latte)], waiter, false)
    await waiter.call(orderingApi.updateOrder, { params: { id: order.id }, body: { allergies: ['milk'] } })
    const send = (confirmAllergy: boolean) =>
      waiter.call(orderingApi.send, { params: { id: order.id }, body: { confirmAllergy } })
    await expect(send(false)).rejects.toMatchObject({ code: 'allergy' })
    await expect(send(true)).resolves.toMatchObject({ lines: [{ allergyConfirmedBy: 'Sara' }] })
  })

  it('takes out what the guest avoids by itself, or tells the kitchen', async () => {
    const id = crypto.randomUUID()
    guests.set(id, nutGuest(id))
    const order = await t.as(company, async (ctx) =>
      placeGuestOrder(ctx, { tableId: tables.T2, guestId: id, lines: [item(menu.items.margherita)] }),
    )
    const view = await get(order.orderId)
    expect(view.lines[0]?.options.map((o) => o.name)).toContain('No onion')
    expect(view.lines[0]?.leaveOut).toEqual(['tomato'])
    expect(view.guest?.name).toBe('Layla')
  })
})

describe('cancelling', () => {
  it('needs a manager after sending, asks whether it was made and keeps the record', async () => {
    const order = await open([tables.T1])
    const sent = await add(order.id, [item(menu.items.latte, 3)])
    const lineId = sent.lines[0]?.id ?? ''
    await expect(waiter.call(orderingApi.removeLine, { params: { id: lineId } })).rejects.toMatchObject({
      code: 'already_sent',
    })
    const cancel = (approvalToken?: string) =>
      waiter.call(orderingApi.cancelLine, {
        params: { id: lineId },
        body: { reason: 'Guest changed their mind', made: true, qty: 1_000 },
        ...(approvalToken ? { approval: approvalToken } : {}),
      })
    await expect(cancel()).rejects.toMatchObject({
      status: 403,
      details: { permission: 'ordering.void_sent' },
    })
    const after = await cancel(await approval('ordering.void_sent'))
    expect(after.lines.map((l) => [l.state, l.qty, l.amountFils])).toEqual([
      ['sent', 2_000, 4_000],
      ['cancelled', 1_000, 0],
    ])
    expect(after.totals.totalFils).toBe(4_000)
    expect(await events('ordering.line_voided', order.id)).toMatchObject([
      { made: true, valueFils: 2_000, line: { qty: 1_000, menuItemId: menu.items.latte } },
    ])
    const [ticket] = await ticketsOf(order.id)
    expect(ticket?.lines.map((l) => [l.qty, l.cancelled])).toEqual([
      [2_000, false],
      [1_000, true],
    ])
    const detail = await company.owner.call(orderingApi.historyDetail, { params: { id: order.id } })
    expect(detail.log.find((l) => l.action === 'ordering.line_cancelled')?.approvedBy).toBe('Omar')
  })

  it('removes an unsent item without a trace in the kitchen or a void', async () => {
    const order = await open([tables.T1])
    const draft = await add(order.id, [item(menu.items.latte)], waiter, false)
    const after = await waiter.call(orderingApi.removeLine, { params: { id: draft.lines[0]?.id ?? '' } })
    expect(after.lines).toHaveLength(0)
    expect(await events('ordering.line_voided', order.id)).toHaveLength(0)
  })

  it('cancels a whole order and frees the table', async () => {
    const order = await open([tables.T1])
    await add(order.id, [item(menu.items.latte)])
    await expect(
      waiter.call(orderingApi.cancelOrder, { params: { id: order.id }, body: { reason: 'Left' } }),
    ).rejects.toMatchObject({ status: 403 })
    const gone = await manager.call(orderingApi.cancelOrder, {
      params: { id: order.id },
      body: { reason: 'Left', made: false },
    })
    expect(gone.status).toBe('cancelled')
    expect(await events('ordering.order_cancelled', order.id)).toHaveLength(1)
    expect((await open([tables.T1])).id).not.toBe(order.id)
  })
})

describe('discounts', () => {
  const discount = (
    orderId: string,
    body: { lineId?: string; kind: 'percent' | 'amount' | 'free'; value?: number },
    client: Client = waiter,
    approvalToken?: string,
  ) =>
    client.call(orderingApi.addDiscount, {
      params: { id: orderId },
      body: { reason: 'Regular guest', ...body },
      ...(approvalToken ? { approval: approvalToken } : {}),
    })

  it('limits what staff give, counting discounts together, and lets a manager approve more', async () => {
    const order = await open([tables.T1])
    const view = await add(order.id, [item(menu.items.margherita), item(menu.items.latte)])
    const lineId = view.lines[0]?.id ?? ''
    await discount(order.id, { lineId, kind: 'percent', value: 1_000 })
    // Together with the 10% on the pizza, another 5% on everything would pass the 10% limit.
    await expect(discount(order.id, { kind: 'percent', value: 500 })).rejects.toMatchObject({ status: 403 })
    await discount(order.id, { kind: 'percent', value: 200 })
    expect((await get(order.id)).totals).toMatchObject({ totalFils: 5_929, discountFils: 571 })
    // A line counts its share of the order discount too.
    await expect(discount(order.id, { lineId, kind: 'percent', value: 900 })).rejects.toMatchObject({
      status: 403,
    })
    await expect(discount(order.id, { lineId, kind: 'percent', value: 500 })).resolves.toBeTruthy()
    await expect(discount(order.id, { kind: 'percent', value: 900 })).rejects.toMatchObject({
      status: 403,
      details: { permission: 'ordering.discount_large' },
    })
    const approved = await discount(
      order.id,
      { lineId, kind: 'free' },
      waiter,
      await approval('ordering.discount_large'),
    )
    expect(approved.discounts.find((d) => d.lineId === lineId)).toMatchObject({
      kind: 'free',
      approvedBy: 'Omar',
    })
    const removed = await waiter.call(orderingApi.removeDiscount, {
      params: { id: approved.discounts.find((d) => d.lineId === null)?.id ?? '' },
    })
    expect(removed.totals.totalFils).toBe(2_000)
  })

  it('takes an amount off the order to the fils', async () => {
    const order = await open([tables.T1])
    await add(order.id, [item(menu.items.margherita), item(menu.items.latte)])
    const after = await discount(order.id, { kind: 'amount', value: 999 }, manager)
    expect(after.totals.totalFils).toBe(6_500 - 999)
    expect(after.lines.reduce((s, l) => s + l.amountFils, 0)).toBe(after.totals.totalFils)
  })
})

describe('checks and payment', () => {
  const split = (orderId: string, body: Parameters<typeof waiter.call<typeof orderingApi.split>>[1]) =>
    waiter.call(orderingApi.split, { ...body, params: { id: orderId } })

  it('splits evenly, issues one invoice per check to the fils and frees the table', async () => {
    const order = await open([tables.T1])
    await waiter.call(orderingApi.updateOrder, { params: { id: order.id }, body: { covers: 3 } })
    await add(order.id, [item(menu.items.margherita, 1), item(menu.items.latte, 1)])
    await discount3(order.id)
    const total = (await get(order.id)).totals.totalFils
    const three = await split(order.id, { body: { by: 'even', ways: 3 } })
    expect(three.checks).toHaveLength(3)
    expect(three.checks.map((c) => c.totals.totalFils).reduce((a, b) => a + b)).toBe(total)
    const results = []
    for (const check of three.checks) results.push(await pay(check.id, check.totals.totalFils))
    expect(results.map((r) => r.orderClosed)).toEqual([false, false, true])
    const issued = await invoices(order.id)
    expect(issued.reduce((s, i) => s + i.totalFils, 0)).toBe(total)
    const done = await get(order.id)
    expect(done).toMatchObject({ status: 'closed', openFils: 0, paidFils: total })
    expect(await events('ordering.check_closed', order.id)).toHaveLength(3)
    expect(await events('ordering.order_closed', order.id)).toMatchObject([{ totalFils: total, covers: 3 }])
    expect((await open([tables.T1])).id).not.toBe(order.id)
  })

  async function discount3(orderId: string) {
    await manager.call(orderingApi.addDiscount, {
      params: { id: orderId },
      body: { kind: 'amount', value: 100, reason: 'Offer' },
    })
  }

  it('splits by seat, by item and by amount, and sharing a dish loses nothing', async () => {
    const order = await open([tables.T1])
    await idSeen(order.id)
    const view = await add(order.id, [
      item(menu.items.margherita, 1, { seat: 1 }),
      item(menu.items.latte, 1, { seat: 2 }),
      item(menu.items.mojito),
    ])
    const [pizza, latte, mojito] = view.lines.map((l) => l.id)
    const bySeat = await split(order.id, { body: { by: 'seat' } })
    expect(bySeat.checks.map((c) => c.totals.totalFils)).toEqual([7_250, 4_750])

    const byItem = await split(order.id, {
      body: { by: 'items', checks: [[pizza ?? ''], [latte ?? '', pizza ?? '']] },
    })
    // The mojito was on neither, so it stays on the first check.
    expect(byItem.checks.map((c) => [c.rest, c.totals.totalFils])).toEqual([
      [true, 5_500],
      [false, 2_250],
      [false, 4_250],
    ])
    expect(byItem.checks[1]?.lines[0]?.qty).toBe(500)
    expect(mojito).toBeTruthy()

    const byAmount = await split(order.id, { body: { by: 'amount', amounts: [10_000, 2_000] } })
    expect(byAmount.checks.map((c) => c.totals.totalFils)).toEqual([10_000, 2_000])
    await expect(split(order.id, { body: { by: 'amount', amounts: [100, 200] } })).rejects.toMatchObject({
      code: 'amounts_differ',
    })
    const byPercent = await split(order.id, { body: { by: 'percent', percents: [50, 30, 20] } })
    expect(byPercent.checks.map((c) => c.totals.totalFils)).toEqual([6_000, 3_600, 2_400])
    await expect(split(order.id, { body: { by: 'percent', percents: [50, 30] } })).rejects.toMatchObject({
      code: 'percents_differ',
    })
    const back = await split(order.id, { body: { by: 'none' } })
    expect(back.checks).toHaveLength(1)
    expect(back.checks[0]?.totals.totalFils).toBe(12_000)
  })

  it('refuses overpayment and takes money once when two phones pay the same bill', async () => {
    const order = await open([tables.T1])
    const view = await add(order.id, [item(menu.items.margherita)])
    const check = view.checks[0]?.id ?? ''
    await expect(pay(check, 4_501)).rejects.toMatchObject({ code: 'overpayment' })
    const both = await Promise.allSettled([pay(check, 4_500), pay(check, 4_500)])
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await invoices(order.id)).toHaveLength(1)
  })

  it('counts a repeated payment once, takes parts, rounds cash and issues a company invoice', async () => {
    await company.owner.call(identityApi.updateCompany, {
      body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
    })
    const order = await open([tables.T1])
    const view = await add(order.id, [item(menu.items.latte, 1, { options: [opt('Oat')] })])
    const check = view.checks[0]?.id ?? ''
    await waiter.call(orderingApi.setBuyer, {
      params: { id: check },
      body: { buyer: { name: 'Gulf Trading LLC', trn: '100000000000003' } },
    })
    const paymentId = crypto.randomUUID()
    expect(await pay(check, 1_000, paymentId)).toMatchObject({ openFils: 1_400, invoice: null })
    expect(await pay(check, 1_000, paymentId)).toMatchObject({ openFils: 1_400, invoiceId: null })
    // A paid-for item can no longer be cancelled or discounted.
    await expect(
      manager.call(orderingApi.cancelLine, {
        params: { id: view.lines[0]?.id ?? '' },
        body: { reason: 'x', made: false },
      }),
    ).rejects.toMatchObject({ code: 'already_paid' })
    await expect(split(order.id, { body: { by: 'even', ways: 2 } })).rejects.toMatchObject({
      code: 'already_paid',
    })
    const lastId = crypto.randomUUID()
    const done = await pay(check, 1_375, lastId, { roundingFils: -25 })
    // A till that lost the answer asks again and can still print.
    expect(await pay(check, 1_375, lastId)).toMatchObject({ openFils: 0, invoiceId: done.invoice?.id })
    expect(done.invoice).toMatchObject({
      kind: 'full',
      buyer: { name: 'Gulf Trading LLC' },
      totals: { totalFils: 2_375, roundingFils: -25 },
    })
    await company.owner.call(identityApi.updateCompany, {
      body: { name: 'Palm', legalName: 'Palm LLC', language: 'en' },
    })
  })

  it('sends what was paid for before it was sent, as at a counter', async () => {
    const order = await waiter.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const view = await add(order.id, [item(menu.items.latte)], waiter, false)
    await pay(view.checks[0]?.id ?? '', 2_000)
    expect((await get(order.id)).status).toBe('closed')
    expect(await ticketsOf(order.id)).toHaveLength(1)
    const screen = (await waiter.call(orderingApi.board)).orders.find((o) => o.id === order.id)
    expect(screen).toBeUndefined()
  })

  it('records every request for a bill and marks changes made after it', async () => {
    const order = await open([tables.T1])
    const view = await add(order.id, [item(menu.items.latte)])
    const check = view.checks[0]?.id ?? ''
    const print = async () => {
      await waiter.call(orderingApi.printBill, { params: { id: check } })
      return waiter.call(orderingApi.bill, { params: { id: check } })
    }
    expect(await print()).toMatchObject({ copy: false, totals: { totalFils: 2_000 }, tableNames: ['T1'] })
    expect((await print()).copy).toBe(true)
    expect((await get(order.id)).billAskedAt).not.toBeNull()
    await add(order.id, [item(menu.items.latte)])
    expect(await get(order.id)).toMatchObject({ changedAfterBill: true, billAskedAt: null })
  })

  it('closes a free check without money', async () => {
    const order = await open([tables.T1])
    const view = await add(order.id, [item(menu.items.latte)])
    await manager.call(orderingApi.addDiscount, {
      params: { id: order.id },
      body: { kind: 'free', reason: "Manager's gift" },
    })
    const done = await waiter.call(orderingApi.closeFree, { params: { id: view.checks[0]?.id ?? '' } })
    expect(done.status).toBe('closed')
    expect((await invoices(order.id))[0]?.totalFils).toBe(0)
  })
})

describe('moving people and food', () => {
  it('moves and joins tables, but never onto someone else', async () => {
    const one = await open([tables.T1])
    await open([tables.T2])
    const move = (tableIds: string[]) =>
      waiter.call(orderingApi.setTables, { params: { id: one.id }, body: { tableIds } })
    await expect(move([tables.T2])).rejects.toMatchObject({ code: 'table_taken' })
    expect((await move([tables.T3, tables.T4])).tableNames.sort()).toEqual(['T3', 'T4'])
    expect((await open([tables.T4])).id).toBe(one.id)
    expect((await move([tables.T3])).tableNames).toEqual(['T3'])
    expect((await open([tables.T1])).id).not.toBe(one.id)
  })

  it('moves items with their place in the kitchen, and merges when everything goes', async () => {
    const one = await open([tables.T1])
    const view = await add(one.id, [item(menu.items.margherita), item(menu.items.latte)])
    const [pizza, latte] = view.lines.map((l) => l.id)
    const first = await waiter.call(orderingApi.moveLines, {
      params: { id: one.id },
      body: { lineIds: [latte ?? ''], toTableId: tables.T2 },
    })
    expect(first.to.tableNames).toEqual(['T2'])
    expect(first.from.totals.totalFils + first.to.totals.totalFils).toBe(6_500)
    expect((await ticketsOf(first.to.id))[0]?.lines.map((l) => l.name)).toEqual(['Latte'])
    const merged = await waiter.call(orderingApi.moveLines, {
      params: { id: one.id },
      body: { lineIds: [pizza ?? ''], toOrderId: first.to.id },
    })
    expect(merged.from.status).toBe('cancelled')
    expect(merged.to.totals.totalFils).toBe(6_500)
    expect(await ticketsOf(first.to.id)).toHaveLength(2)
  })

  it('hands a table over and repeats the last round unsent', async () => {
    const order = await open([tables.T1])
    await idSeen(order.id)
    await add(order.id, [item(menu.items.mojito, 2)])
    const handed = await waiter.call(orderingApi.handOver, {
      params: { id: order.id },
      body: { userId: manager.userId },
    })
    expect(handed.waiterName).toBe('Omar')
    const again = await waiter.call(orderingApi.repeatRound, { params: { id: order.id } })
    expect(again.lines.map((l) => [l.name, l.qty, l.state])).toEqual([
      ['Mojito', 2_000, 'sent'],
      ['Mojito', 2_000, 'draft'],
    ])
  })
})

describe('orders from a guest’s phone', () => {
  const guestOrder = (lines: OrderLineRequest[], tableId = tables.T5) =>
    t.as(company, (ctx) => placeGuestOrder(ctx, { tableId, lines }))

  it('joins the table’s order and goes straight to the kitchen', async () => {
    const order = await open([tables.T5])
    const placed = await guestOrder([item(menu.items.latte, 1, { note: 'Extra hot' })])
    expect(placed).toMatchObject({ orderId: order.id, awaitingStaff: false })
    const [ticket] = await ticketsOf(order.id)
    expect(ticket?.lines[0]).toMatchObject({ name: 'Latte', note: 'Extra hot' })
  })

  it('waits for staff when an ID must be checked, or when the branch says so', async () => {
    const placed = await guestOrder([item(menu.items.mojito)])
    expect(placed.awaitingStaff).toBe(true)
    expect(placed.waitingLineIds).toEqual(placed.lineIds)
    expect(await ticketsOf(placed.orderId)).toHaveLength(0)
    expect((await get(placed.orderId)).totals.totalFils).toBe(0)
    expect((await waiter.call(orderingApi.board)).orders.find((o) => o.id === placed.orderId)?.pending).toBe(
      1,
    )
    const answer = (accept: boolean) =>
      waiter.call(orderingApi.acceptGuestLines, { params: { id: placed.orderId }, body: { accept } })
    await idSeen(placed.orderId)
    await answer(true)
    expect(await ticketsOf(placed.orderId)).toHaveLength(1)
    await expect(answer(true)).rejects.toMatchObject({ code: 'nothing_pending' })

    const settings = await company.owner.call(orderingApi.settings)
    await company.owner.call(orderingApi.saveSettings, { body: { ...settings, acceptGuestOrders: true } })
    expect((await guestOrder([item(menu.items.latte)], tables.T6)).awaitingStaff).toBe(true)
    await company.owner.call(orderingApi.saveSettings, { body: settings })
  })
})

describe('what is offered first', () => {
  it('is what sells at this hour, once the venue switches it on', async () => {
    const sell = async (itemId: string, qty: number) => {
      const order = await open([])
      await add(order.id, [item(itemId, qty)])
    }
    // Yesterday: many pizzas at lunch, coffees in the morning.
    t.clock.set('2026-12-31T09:00:00Z')
    await sell(menu.items.margherita, 90)
    t.clock.set('2026-12-31T04:00:00Z')
    await sell(menu.items.latte, 40)
    t.clock.set('2027-01-01T04:20:00Z')
    const popular = () => waiter.call(orderingApi.popularItems)
    expect((await popular())[0]).toBe(menu.items.margherita)

    const settings = await company.owner.call(orderingApi.settings)
    await company.owner.call(orderingApi.saveSettings, { body: { ...settings, popularThisHour: true } })
    // The morning's seller first, and the rest behind it.
    expect((await popular()).slice(0, 2)).toEqual([menu.items.latte, menu.items.margherita])
    await company.owner.call(orderingApi.saveSettings, { body: settings })
  })
})

describe('alcohol by the law', () => {
  // Saved whole each time, so the owner's yes to guests ordering by themselves is said again.
  const rules = (body: object) =>
    company.owner.call(complianceApi.saveServing, { body: { alcoholSelfOrder: 'allow', ...body } })
  const mojito = () => [item(menu.items.mojito)]

  it('is not sold where the branch has no licence, by staff or by phone, also inside a set', async () => {
    const dry = await t.company()
    const theirMenu = await seedMenu(t, dry)
    const theirTables = await seedTables(t, dry)
    const order = await dry.owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [theirTables.T1] },
    })
    const refused = { code: 'serve_not_licensed' }
    const set = item(theirMenu.items.lunch, 1, {
      choices: [
        {
          stepId: theirMenu.steps.main,
          menuItemId: theirMenu.items.margherita,
          options: [{ optionId: theirMenu.options.Regular ?? '' }],
        },
        { stepId: theirMenu.steps.drink, menuItemId: theirMenu.items.mojito, options: [] },
      ],
    })
    for (const line of [item(theirMenu.items.mojito), set]) {
      await expect(
        dry.owner.call(orderingApi.addLines, { params: { id: order.id }, body: { lines: [line] } }),
      ).rejects.toMatchObject(refused)
      await expect(
        t.as(dry, (ctx) => placeGuestOrder(ctx, { tableId: theirTables.T2, lines: [line] })),
      ).rejects.toMatchObject(refused)
    }
  })

  it('is not served by somebody under 21 in Abu Dhabi', async () => {
    const young = await t.person(company, 'waiter', { name: 'Young' })
    await company.owner.call(peopleApi.saveStaff, {
      params: { id: newId() },
      body: {
        name: 'Young',
        job: 'waiter',
        userId: young.userId,
        homeBranchId: company.branchId,
        branchIds: [company.branchId],
        startDate: '2026-01-01',
        birthDate: '2007-06-01',
      },
    })
    const emirate = (code: 'AUH' | 'DXB') =>
      t.as(company, (ctx) =>
        ctx.tx
          .updateTable('identity.branch')
          .set({ emirate: code })
          .where('id', '=', company.branchId)
          .execute(),
      )
    const [before] = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('identity.branch').select('emirate').where('id', '=', company.branchId).execute(),
    )
    const order = await open([tables.T1])
    // Elsewhere the rota warns; only Abu Dhabi refuses the sale.
    await add(order.id, mojito(), young, false)
    await emirate('AUH')
    await expect(add(order.id, mojito(), young, false)).rejects.toMatchObject({
      code: 'serve_underage_staff',
    })
    await add(order.id, [item(menu.items.latte)], young, false)
    await add(order.id, mojito(), waiter, false)
    await emirate(before?.emirate as 'DXB')
  })

  it('stays at the table', async () => {
    const away = await waiter.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
    await expect(add(away.id, mojito())).rejects.toMatchObject({ code: 'serve_not_in_delivery' })
  })

  it('is asked again when it is sent, because an hour may have passed', async () => {
    const before = t.clock.now().toISOString()
    await rules({ alcoholFrom: '12:00', alcoholTo: '01:00', dryDays: ['2027-01-07'] })
    t.clock.set('2027-01-06T00:50:00+04:00')
    const order = await open([tables.T1])
    await add(order.id, mojito(), waiter, false)
    t.clock.set('2027-01-06T01:05:00+04:00')
    await expect(waiter.call(orderingApi.send, { params: { id: order.id }, body: {} })).rejects.toMatchObject(
      { code: 'serve_outside_hours' },
    )
    expect(await ticketsOf(order.id)).toHaveLength(0)
    t.clock.set('2027-01-07T20:00:00+04:00')
    await expect(add(order.id, mojito())).rejects.toMatchObject({ code: 'serve_dry_day' })
    await rules({})
    t.clock.set(before)
  })
})

describe('a second round from a guest’s phone', () => {
  const place = (lines: OrderLineRequest[], customerName: string, note?: string) =>
    t.as(company, (ctx) =>
      placeGuestOrder(ctx, { tableId: tables.T5, lines, customerName, ...(note ? { note } : {}) }),
    )

  it('sends the food at once and holds only what needs an ID check', async () => {
    const placed = await place([item(menu.items.latte), item(menu.items.mojito)], 'Ali')
    expect(placed.waitingLineIds).toEqual([placed.lineIds[1]])
    const [ticket, ...others] = await ticketsOf(placed.orderId)
    expect(others).toHaveLength(0)
    expect(ticket?.lines.map((l) => l.name)).toEqual(['Latte'])
    expect((await get(placed.orderId)).lines.map((l) => l.state)).toEqual(['sent', 'pending'])
  })

  it('keeps every note with its writer, also on a table that already has an order', async () => {
    const first = await place([item(menu.items.latte)], 'Ali', 'Birthday')
    const second = await place([item(menu.items.latte)], 'Sam', 'No ice')
    expect(second.orderId).toBe(first.orderId)
    expect((await get(first.orderId)).note).toBe('Ali: Birthday\nSam: No ice')
    expect((await ticketsOf(first.orderId)).at(-1)?.note).toBe('Ali: Birthday\nSam: No ice')
  })
})

describe('events from other modules', () => {
  it('opens one order when a booked party arrives, even if told twice', async () => {
    const booking = {
      reservationId: crypto.randomUUID(),
      guestId: null,
      name: 'Hassan',
      phone: null,
      language: 'ar' as const,
      at: t.clock.now().toISOString(),
      partySize: 5,
      tableIds: [tables.T6],
      source: 'phone' as const,
      orderId: null,
    }
    await t.as(company, (ctx) => ctx.emit('reservations.arrived', booking))
    await t.as(company, (ctx) => ctx.emit('reservations.arrived', booking))
    await t.drainEvents()
    const { orders } = await waiter.call(orderingApi.board)
    expect(orders.filter((o) => o.customerName === 'Hassan')).toMatchObject([
      { covers: 5, tableIds: [tables.T6] },
    ])
  })

  it('makes the first to take their order the waiter of a party the host seated', async () => {
    await t.as(company, (ctx) =>
      ctx.emit('reservations.arrived', {
        reservationId: crypto.randomUUID(),
        guestId: null,
        name: 'Noura',
        phone: null,
        language: 'ar' as const,
        at: t.clock.now().toISOString(),
        partySize: 2,
        tableIds: [tables.T5],
        source: 'phone' as const,
        orderId: null,
      }),
    )
    await t.drainEvents()
    const seated = await open([tables.T5])
    expect(seated.waiterName).toBeNull()
    expect((await add(seated.id, [item(menu.items.latte)])).waiterName).toBe('Sara')
    const order = await add(seated.id, [item(menu.items.latte)], manager)
    expect(order.waiterName).toBe('Sara')
    await pay(order.checks[0]?.id ?? '', order.openFils)
    expect(await invoices(order.id)).toMatchObject([{ staffId: waiter.userId }])
  })

  it('closes the empty order of a party that left, and keeps one with food on it', async () => {
    const party = (tableId: string) => ({
      reservationId: crypto.randomUUID(),
      guestId: null,
      name: 'Gone',
      phone: null,
      language: 'en' as const,
      at: t.clock.now().toISOString(),
      partySize: 2,
      tableIds: [tableId],
      source: 'phone' as const,
    })
    const empty = party(tables.T3)
    const eating = party(tables.T4)
    for (const booking of [empty, eating]) {
      await t.as(company, (ctx) => ctx.emit('reservations.arrived', { ...booking, orderId: null }))
    }
    await t.drainEvents()
    const atTable = async (tableId: string) =>
      (await waiter.call(orderingApi.board)).orders.filter((o) => o.tableIds.includes(tableId))
    await add((await atTable(tables.T4))[0]?.id ?? '', [item(menu.items.latte)])
    for (const booking of [empty, eating, empty]) {
      await t.as(company, (ctx) => ctx.emit('reservations.left', booking))
    }
    await t.drainEvents()
    expect(await atTable(tables.T3)).toEqual([])
    expect(await atTable(tables.T4)).toHaveLength(1)
  })

  it('gives a new company its reasons once', async () => {
    const reasons = await company.owner.call(orderingApi.reasons)
    expect(reasons.filter((r) => r.kind === 'cancel').length).toBeGreaterThan(2)
    await t.as(company, (ctx) => ctx.emit('identity.company_created', { companyId: company.companyId }))
    await t.drainEvents()
    expect(await company.owner.call(orderingApi.reasons)).toHaveLength(reasons.length)
  })
})

describe('a guest found by the waiter', () => {
  it('brings their allergies, and the order keeps the first guest it was given', async () => {
    const guestId = crypto.randomUUID()
    guests.set(guestId, nutGuest(guestId))
    const order = await open([tables.T5])
    const attach = (id: string) =>
      waiter.call(orderingApi.attachGuest, { params: { id: order.id }, body: { guestId: id } })
    await expect(attach(crypto.randomUUID())).rejects.toMatchObject({ status: 404 })
    expect(await attach(guestId)).toMatchObject({ allergies: ['tree_nuts'], guest: { id: guestId } })
    await attach(guestId)
    const other = crypto.randomUUID()
    guests.set(other, nutGuest(other))
    await expect(attach(other)).rejects.toMatchObject({ code: 'has_guest' })
  })
})

describe('countdowns', () => {
  it('takes a portion when ordered and gives it back only if it was never made', async () => {
    const left = async () =>
      (
        await t.as(company, (ctx) =>
          ctx.tx
            .selectFrom('catalog.availability')
            .select('remaining')
            .where('itemId', '=', menu.items.latte)
            .executeTakeFirstOrThrow(),
        )
      ).remaining
    await company.owner.call(catalogApi.setAvailability, {
      body: { itemId: menu.items.latte, action: 'count', remaining: 5, for: 'today' },
    })
    const order = await open([tables.T1])
    const draft = await add(order.id, [item(menu.items.latte, 2)], waiter, false)
    expect(await left()).toBe(3)
    const lineId = draft.lines[0]?.id ?? ''
    await waiter.call(orderingApi.changeLine, { params: { id: lineId }, body: item(menu.items.latte, 5) })
    expect(await left()).toBe(0)
    await expect(add(order.id, [item(menu.items.latte)])).rejects.toMatchObject({ code: 'sold_out' })
    await waiter.call(orderingApi.removeLine, { params: { id: lineId } })
    expect(await left()).toBe(5)

    const sent = await add(order.id, [item(menu.items.latte, 2)])
    const cancel = (made: boolean) =>
      manager.call(orderingApi.cancelLine, {
        params: { id: sent.lines.find((l) => l.state === 'sent')?.id ?? '' },
        body: { reason: 'x', made, qty: 1_000 },
      })
    await cancel(true)
    expect(await left()).toBe(3)
    await cancel(false)
    expect(await left()).toBe(4)
    await company.owner.call(catalogApi.setAvailability, {
      body: { itemId: menu.items.latte, action: 'available' },
    })
  })
})

describe('a guest who asks to be forgotten', () => {
  const forget = async (guestId: string) => {
    guests.delete(guestId)
    await t.as(company, (ctx) => ctx.emit('guests.erased', { guestId }))
    await t.drainEvents()
  }

  it('is taken off a running order, and the kitchen keeps the warning', async () => {
    const guestId = crypto.randomUUID()
    guests.set(guestId, nutGuest(guestId))
    const placed = await t.as(company, (ctx) =>
      placeGuestOrder(ctx, {
        tableId: tables.T2,
        guestId,
        note: 'Window please',
        lines: [item(menu.items.margherita, 1, { options: [opt('Cashew pesto')], confirmAllergy: true })],
      }),
    )
    await forget(guestId)
    const view = await get(placed.orderId)
    expect(view).toMatchObject({ guest: null, customerName: null, note: 'Window please' })
    expect(view.allergies).toEqual(['tree_nuts'])
    expect(view.lines[0]).toMatchObject({ allergyConflicts: ['tree_nuts'], addedBy: 'Guest' })
    expect((await ticketsOf(placed.orderId))[0]?.allergies).toEqual(['tree_nuts'])
  })

  it('leaves no name, number or allergy on finished orders', async () => {
    const guestId = crypto.randomUUID()
    guests.set(guestId, nutGuest(guestId))
    const order = await t.as(company, (ctx) =>
      placeGuestOrder(ctx, {
        channel: 'web',
        guestId,
        customerName: 'Noor',
        phone: '0501234567',
        lines: [item(menu.items.margherita, 1, { options: [opt('Cashew pesto')], confirmAllergy: true })],
      }),
    )
    const check = (await get(order.orderId)).checks[0]
    await pay(check?.id ?? '', check?.totals.totalFils ?? 0)
    await forget(guestId)
    const view = await get(order.orderId)
    expect(view).toMatchObject({ customerName: null, phone: null, allergies: [], status: 'closed' })
    expect(view.lines[0]?.allergyConflicts).toEqual([])
  })
})

describe('the pickup screen', () => {
  it('shows numbers of orders without a table to a paired screen', async () => {
    t.clock.set('2027-01-10T12:00:00+04:00')
    const takeaway = await waiter.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
    await add(takeaway.id, [item(menu.items.latte)])
    const dineIn = await open([tables.T1])
    await add(dineIn.id, [item(menu.items.latte)])
    const { pairingCode } = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Pickup', kind: 'customer_display' },
    })
    const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
    const screen = t.anonymous()
    screen.deviceToken = deviceToken
    expect(await screen.call(orderingApi.pickup)).toEqual({ preparing: [takeaway.number], ready: [] })
    const [ticket] = await ticketsOf(takeaway.id)
    const id = ticket?.id ?? ''
    await kitchen.call(orderingApi.bumpTicket, { params: { id }, body: { from: 'new' } })
    await kitchen.call(orderingApi.bumpTicket, { params: { id }, body: { from: 'preparing' } })
    expect(await screen.call(orderingApi.pickup)).toEqual({ preparing: [], ready: [takeaway.number] })
  })
})
