/**
 * What a busy request costs the database, in statements. Thirty branches share one server process, so a check that
 * reads the same rows again, or a watcher that reloads an order for nothing, shows up as slow screens in the evening.
 * A number here may go up when a request does more than it did: say what in the commit. Read a row once
 * (platform/remember.ts) and ask whether there is anything to do before loading, first.
 */
import { guestOrderingApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import pg from 'pg'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { seedTables } from './floor-fixture.ts'
import { phoneAt } from './guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

let counted: number | null = null
const real = pg.Client.prototype.query as (...args: unknown[]) => unknown
const counting = function (this: pg.Client, ...args: unknown[]) {
  if (counted !== null) counted += 1
  return real.apply(this, args)
}

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  pg.Client.prototype.query = counting as typeof pg.Client.prototype.query
})
afterAll(async () => {
  pg.Client.prototype.query = real as typeof pg.Client.prototype.query
  await t.close()
})

const cost: Record<string, number> = {}
async function measured<T>(request: string, work: () => Promise<T>): Promise<T> {
  counted = 0
  try {
    return await work()
  } finally {
    cost[request] = counted
    counted = null
  }
}

/** A few more than each takes today. */
const BUDGET: Record<string, number> = {
  'open order': 58,
  'send two dishes': 87,
  'send four dishes': 87,
  'read order': 32,
  served: 41,
  'start card': 51,
  'card result': 123,
  'pay cash': 129,
  'guest order': 134,
  'guest state': 43,
  'guest menu': 37,
  board: 31,
  kitchen: 28,
}

it('keeps the busy requests within their number of statements', async () => {
  const menu = await seedMenu(t, company)
  const tables = await seedTables(t, company)
  const { owner } = company
  await owner.call(guestOrderingApi.saveSettings, {
    body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true },
  })
  await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 50_000 } })
  const latte = {
    menuItemId: menu.items.latte,
    qty: 1_000,
    options: [{ optionId: menu.options['Full fat'] as string }],
  }
  const pizza = {
    menuItemId: menu.items.margherita,
    qty: 1_000,
    options: [{ optionId: menu.options.Regular as string }],
  }
  const open = (table: keyof typeof tables) =>
    owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables[table] as string], covers: 2 },
    })
  const order = await measured('open order', () => open('T1'))
  const params = { id: order.id }
  const send = (id: string, lines: (typeof latte)[]) =>
    owner.call(orderingApi.addLines, { params: { id }, body: { lines, send: true } })
  await measured('send two dishes', () => send(order.id, [latte, pizza]))
  await measured('send four dishes', () => send(order.id, [latte, pizza, latte, pizza]))
  const read = await measured('read order', () => owner.call(orderingApi.order, { params }))
  await measured('served', () => owner.call(orderingApi.serve, { params }))

  const check = read.checks[0]
  if (!check) throw new Error('The order has no bill')
  const paymentId = crypto.randomUUID()
  await measured('start card', () =>
    owner.call(paymentsApi.startCard, {
      params: { id: check.id },
      body: { paymentId, amountFils: check.openFils },
    }),
  )
  await measured('card result', () =>
    owner.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'approved' } }),
  )

  const second = await open('T2')
  await send(second.id, [latte, pizza])
  const [due] = (await owner.call(orderingApi.order, { params: { id: second.id } })).checks
  if (!due) throw new Error('The order has no bill')
  await measured('pay cash', () =>
    owner.call(paymentsApi.pay, {
      params: { id: due.id },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: due.openFils },
    }),
  )

  const phone = await phoneAt(t, company, tables.T3 as string)
  await measured('guest order', () => phone.call(guestOrderingApi.send, { body: { lines: [latte, pizza] } }))
  await measured('guest state', () => phone.call(guestOrderingApi.state))
  await measured('guest menu', () => phone.call(guestOrderingApi.menu))
  await measured('board', () => owner.call(orderingApi.board))
  await measured('kitchen', () => owner.call(orderingApi.kitchen, { query: {} }))

  const over = Object.entries(cost)
    .filter(([request, statements]) => statements > (BUDGET[request] ?? 0))
    .map(([request, statements]) => `${request}: ${statements} statements, ${BUDGET[request]} allowed`)
  expect(over).toEqual([])
})
