import {
  complianceApi,
  identityApi,
  orderingApi,
  type ReturnInput,
  returnsApi,
  stockApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client & { userId: string }
let other: Client & { userId: string }
let manager: Client & { userId: string }
let kitchen: Client & { userId: string }
const milk = newId()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  other = await t.person(company, 'waiter', { name: 'Lina' })
  manager = await t.person(company, 'manager', { name: 'Omar', pin: '4321' })
  kitchen = await t.person(company, 'kitchen', { name: 'Chef' })
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: milk },
    body: { name: 'Milk', baseUnit: 'ml', category: 'dairy' },
  })
  await company.owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.latte },
    body: { outputQty: 1_000, lines: [{ ingredientId: milk, qty: 200_000 }] },
  })
  await t.drainEvents()
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.drainEvents()
  await t.as(company, (ctx) =>
    ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute(),
  )
})

const sent = async (menuItemId = menu.items.latte, qty = 1) => {
  const order = await waiter.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
  })
  const after = await waiter.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId, qty: qty * 1_000 }], send: true, holdCourses: [] },
  })
  await t.drainEvents()
  const line = after.lines.at(-1)
  if (!line) throw new Error('no line')
  return { orderId: order.id, lineId: line.id, amountFils: line.amountFils, number: after.number }
}
const record = async (lineId: string, body: ReturnInput, client: Client = waiter, approval?: string) => {
  const done = await client.call(returnsApi.record, {
    params: { id: lineId },
    body,
    ...(approval ? { approval } : {}),
  })
  await t.drainEvents()
  return done
}
const ticketsOf = async (orderId: string) =>
  (await kitchen.call(orderingApi.kitchen, { query: {} })).tickets.filter((k) => k.orderId === orderId)
const milkUsed = (lineOrReturn: string) =>
  t.as(company, async (ctx) =>
    (
      await ctx.tx
        .selectFrom('stock.movement')
        .select(['kind', 'qty'])
        .where('ingredientId', '=', milk)
        .where('sourceId', '=', lineOrReturn)
        .execute()
    ).map((m) => `${m.kind} ${Number(m.qty)}`),
  )
const month = () => t.clock.now().toISOString().slice(0, 7)
const book = () => manager.call(returnsApi.book, { query: { month: month() } })
const find = async (id: string) => (await book()).returns.find((r) => r.id === id)

describe('made again', () => {
  it('goes back to the kitchen first, marked again, costs the guest nothing and counts the stock once more', async () => {
    const dish = await sent()
    const [first] = await ticketsOf(dish.orderId)
    await kitchen.call(orderingApi.bumpTicket, { params: { id: first?.id ?? '' }, body: { from: 'new' } })

    const { id } = await record(
      dish.lineId,
      { problem: 'cold', source: 'kitchen', outcome: 'remade' },
      kitchen,
    )

    const [again] = (await kitchen.call(orderingApi.kitchen, { query: {} })).tickets
    expect(again).toMatchObject({ orderId: dish.orderId, again: true, state: 'new' })
    expect(again?.lines.map((l) => l.name)).toEqual(['Latte'])
    const order = await waiter.call(orderingApi.order, { params: { id: dish.orderId } })
    expect(order.lines.map((l) => [l.state, l.amountFils])).toEqual([['sent', dish.amountFils]])
    expect(await milkUsed(dish.lineId)).toEqual(['sale -200000'])
    expect(await milkUsed(id)).toEqual(['waste -200000'])
    const waste = await company.owner.call(stockApi.log)
    expect(waste.filter((w) => w.reason === 'returned_by_guest')).toHaveLength(1)
    expect(await find(id)).toMatchObject({
      outcome: 'remade',
      lostFils: 0,
      cookName: 'Chef',
      waiterName: 'Sara',
    })
  })

  it('is recorded once when two people say it at the same time', async () => {
    const dish = await sent()
    await record(dish.lineId, { problem: 'cold', outcome: 'remade' })
    await expect(record(dish.lineId, { problem: 'cold', outcome: 'remade' }, kitchen)).rejects.toMatchObject({
      code: 'already_came_back',
    })
    expect((await ticketsOf(dish.orderId)).filter((k) => k.again)).toHaveLength(1)
  })
})

describe('taken off the bill', () => {
  it('needs the right to cancel a sent dish, and then is not also booked as waste', async () => {
    const dish = await sent()
    const body = {
      problem: 'not_liked',
      source: 'taste',
      outcome: 'removed',
      reason: 'Did not like it',
    } as const
    await expect(record(dish.lineId, body)).rejects.toMatchObject({ status: 403 })

    const { approvalToken } = await waiter.call(identityApi.approve, {
      body: { pin: '4321', permission: 'ordering.void_sent', branchId: company.branchId },
    })
    const { id } = await record(dish.lineId, body, waiter, approvalToken)

    const order = await waiter.call(orderingApi.order, { params: { id: dish.orderId } })
    expect(order.lines.map((l) => l.state)).toEqual(['cancelled'])
    expect(await find(id)).toMatchObject({ lostFils: dish.amountFils, outcome: 'removed' })
    expect(await milkUsed(id)).toEqual([])
    expect(await milkUsed(dish.lineId)).toEqual(['sale -200000'])
  })

  it('takes only as many as came back', async () => {
    const dish = await sent(menu.items.latte, 3)
    const { id } = await record(
      dish.lineId,
      { problem: 'wrong_dish', outcome: 'swapped', reason: 'Wrong dish', qty: 1_000 },
      manager,
    )
    const order = await waiter.call(orderingApi.order, { params: { id: dish.orderId } })
    expect(order.lines.map((l) => [l.state, l.qty]).sort()).toEqual([
      ['cancelled', 1_000],
      ['sent', 2_000],
    ])
    expect(await find(id)).toMatchObject({ qty: 1_000, lostFils: dish.amountFils / 3 })
  })

  it('is refused for a dish that was never sent', async () => {
    const order = await waiter.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1] },
    })
    const drafted = await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: false, holdCourses: [] },
    })
    await expect(
      record(drafted.lines[0]?.id ?? '', { problem: 'cold', outcome: 'nothing' }),
    ).rejects.toMatchObject({ code: 'not_sent' })
  })
})

describe('what touches a guest’s health', () => {
  it.each([
    ['foreign_object', 'foreign_object'],
    ['allergy', 'allergic_reaction'],
  ] as const)('%s opens one incident and tells the manager', async (problem, kind) => {
    const dish = await sent()
    await record(dish.lineId, { problem, outcome: 'nothing', note: 'A piece of wire' })

    const { incidents } = await company.owner.call(complianceApi.incidents)
    const mine = incidents.filter((i) => i.orderRef === `#${dish.number}`)
    expect(mine.map((i) => i.kind)).toEqual([kind])
    const alerts = await manager.call(identityApi.listNotifications, { query: {} })
    expect(alerts.items.some((n) => n.kind === 'compliance.incident_reported')).toBe(true)
  })

  it('opens none for cold food, and keeps the note unreadable in the database', async () => {
    const before = (await company.owner.call(complianceApi.incidents)).incidents.length
    const dish = await sent()
    const { id } = await record(dish.lineId, {
      problem: 'cold',
      outcome: 'nothing',
      note: 'Guest has a fever',
    })
    expect((await company.owner.call(complianceApi.incidents)).incidents).toHaveLength(before)
    const row = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('ordering.dishReturn')
        .select('noteSealed')
        .where('id', '=', id)
        .executeTakeFirstOrThrow(),
    )
    expect(row.noteSealed).not.toContain('fever')
    expect((await find(id))?.note).toBe('Guest has a fever')
  })
})

describe('who is named, and their side', () => {
  it('shows the book only to those who may see past orders', async () => {
    await expect(waiter.call(returnsApi.book, { query: { month: month() } })).rejects.toMatchObject({
      status: 403,
    })
  })

  it('lets the waiter concerned add their side, and nobody else', async () => {
    const dish = await sent()
    const { id } = await record(dish.lineId, { problem: 'late', outcome: 'nothing' }, manager)

    const mine = await waiter.call(returnsApi.mine)
    expect(mine.returns.some((r) => r.id === id)).toBe(true)
    expect(JSON.stringify(mine)).not.toContain('Omar')
    expect((await other.call(returnsApi.mine)).returns.some((r) => r.id === id)).toBe(false)
    await expect(other.call(returnsApi.add, { params: { id }, body: { text: 'no' } })).rejects.toMatchObject({
      status: 403,
    })
    await waiter.call(returnsApi.add, { params: { id }, body: { text: 'The kitchen was full' } })
    await expect(
      waiter.call(returnsApi.add, { params: { id }, body: { source: 'kitchen' } }),
    ).rejects.toMatchObject({ status: 403 })
    await manager.call(returnsApi.add, { params: { id }, body: { source: 'kitchen' } })

    expect(await find(id)).toMatchObject({
      source: 'kitchen',
      notes: [
        { text: 'The kitchen was full', byName: 'Sara' },
        { source: 'kitchen', byName: 'Omar' },
      ],
    })
  })
})

describe('the owner’s page', () => {
  it('adds the month up by dish and reason, with food cost, against the month before', async () => {
    const dish = await sent()
    await record(dish.lineId, { problem: 'wrong_table', outcome: 'remade' })
    const now = await book()
    const group = now.byProblem.find((g) => g.key === 'wrong_table')
    expect(group).toMatchObject({ count: 1, lostFils: 0, countBefore: 0 })
    expect(group?.foodCostFils).toBeGreaterThanOrEqual(0)
    expect(now.total.count).toBe(now.returns.length)
    expect(now.byDish.find((g) => g.name === 'Latte')?.count).toBeGreaterThan(0)

    const [year = 0, of = 0] = month().split('-').map(Number)
    const next = of === 12 ? `${year + 1}-01` : `${year}-${String(of + 1).padStart(2, '0')}`
    const later = await manager.call(returnsApi.book, { query: { month: next } })
    expect(later.total.count).toBe(0)
    expect(later.before.count).toBe(now.total.count)
  })
})
