import { orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { applyPayment } from './index.ts'

/** A table that paid before its food was ready: the waiter still has to find it (audit 4, O7). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
})
afterAll(() => t.close())

it('says which table paid food goes to, without keeping the table taken', async () => {
  const opened = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T2 ?? ''] },
  })
  const order = await company.owner.call(orderingApi.addLines, {
    params: { id: opened.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
  })
  for (const check of order.checks) {
    await t.as(company, (ctx) =>
      applyPayment(ctx, check.id, {
        paymentId: crypto.randomUUID(),
        method: 'cash',
        amountFils: check.openFils,
        tipFils: 0,
      }),
    )
  }
  const kitchen = await company.owner.call(orderingApi.kitchen, { query: {} })
  for (const ticket of kitchen.tickets.filter((k) => k.orderId === order.id)) {
    for (const from of ['new', 'preparing'] as const) {
      await company.owner.call(orderingApi.bumpTicket, { params: { id: ticket.id }, body: { from } })
    }
  }
  const found = (await company.owner.call(orderingApi.board)).orders.find((o) => o.id === order.id)
  expect(found).toMatchObject({ state: 'food_ready', tableIds: [], servedTables: ['T2'] })
})
