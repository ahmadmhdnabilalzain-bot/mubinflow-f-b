import { guestOrderingApi as api, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A photograph of a table code must not be enough to have food cooked (7.7.2). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  await company.owner.call(api.saveSettings, {
    body: { tableCheck: 'first_order', defaultMode: 'order', areaModes: {}, callWaiter: true },
  })
})
afterAll(() => t.close())

const line = () => ({
  menuItemId: menu.items.latte,
  qty: 1_000,
  options: [{ optionId: menu.options['Full fat'] ?? '' }],
})
const orderOn = async (table: string) => {
  const found = (await company.owner.call(orderingApi.board)).orders.find((o) => o.tableIds.includes(table))
  return company.owner.call(orderingApi.order, { params: { id: found?.id ?? '' } })
}

describe('the first order of a free table', () => {
  it('waits for a waiter, and what follows goes straight to the kitchen', async () => {
    const guest = await phoneAt(t, company, tables.T1 ?? '')
    const first = await guest.call(api.send, { body: { lines: [line()] } })
    expect(first.waiting).toBe(true)
    // A second round before anybody looked waits too.
    expect((await guest.call(api.send, { body: { lines: [line()] } })).waiting).toBe(true)
    const order = await orderOn(tables.T1 ?? '')
    await company.owner.call(orderingApi.acceptGuestLines, {
      params: { id: order.id },
      body: { accept: true },
    })
    expect((await guest.call(api.send, { body: { lines: [line()] } })).waiting).toBe(false)
  })

  it('is not asked where a waiter opened the table', async () => {
    await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T2 ?? ''] },
    })
    const guest = await phoneAt(t, company, tables.T2 ?? '')
    expect((await guest.call(api.send, { body: { lines: [line()] } })).waiting).toBe(false)
  })
})
