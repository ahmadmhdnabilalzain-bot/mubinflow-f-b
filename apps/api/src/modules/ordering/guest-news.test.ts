import { guestOrderingApi as api, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A guest who orders from the table is heard by the staff, even when nothing has to be accepted (audit 3, 6). */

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
    body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true },
  })
})
afterAll(() => t.close())

const onBoard = async () =>
  (await company.owner.call(orderingApi.board)).orders.find((o) => o.tableIds.includes(tables.T1 ?? ''))
const line = () => ({
  menuItemId: menu.items.latte,
  qty: 1_000,
  options: [{ optionId: menu.options['Full fat'] ?? '' }],
})

describe('news from a guest', () => {
  it('stays until somebody has seen it, and comes back with the next order', async () => {
    const guest = await phoneAt(t, company, tables.T1 ?? '')
    const sent = await guest.call(api.send, { body: { lines: [line()] } })
    expect(sent.waiting).toBe(false)
    const first = await onBoard()
    expect(first?.guestNewsAt).toBe(t.clock.now().toISOString())

    const seen = await company.owner.call(orderingApi.guestSeen, { params: { id: first?.id ?? '' } })
    expect(seen.guestNewsAt).toBeNull()
    expect((await onBoard())?.guestNewsAt).toBeNull()

    t.clock.advance({ minutes: 5 })
    await guest.call(api.send, { body: { lines: [line()] } })
    expect((await onBoard())?.guestNewsAt).toBe(t.clock.now().toISOString())
  })

  it('is not what a waiter enters', async () => {
    const order = await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T2 ?? ''] },
    })
    await company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [line()], send: true },
    })
    const board = await company.owner.call(orderingApi.board)
    expect(board.orders.find((o) => o.id === order.id)?.guestNewsAt).toBeNull()
  })
})
