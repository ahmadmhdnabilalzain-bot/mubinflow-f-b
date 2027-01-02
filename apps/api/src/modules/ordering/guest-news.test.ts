import { guestOrderingApi as api, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { applyPayment, placeGuestOrder } from './index.ts'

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

  it('rings for a table that pays first only when the money has come', async () => {
    const payBy = new Date(t.clock.now().getTime() + 600_000).toISOString()
    const placed = await t.as(company, (ctx) =>
      placeGuestOrder(ctx, { tableId: tables.T3 ?? '', lines: [line()], payBy }),
    )
    // Found by its number: paying closes the order and frees the table.
    const onT3 = async () =>
      (await company.owner.call(orderingApi.board)).orders.find((o) => o.id === placed.orderId)
    expect((await onT3())?.guestNewsAt).toBeNull()
    const view = await company.owner.call(orderingApi.order, { params: { id: placed.orderId } })
    const [check] = view.checks
    t.clock.advance({ minutes: 1 })
    await t.as(company, (ctx) =>
      applyPayment(ctx, check?.id ?? '', {
        paymentId: crypto.randomUUID(),
        method: 'cash',
        amountFils: check?.openFils ?? 0,
        tipFils: 0,
      }),
    )
    expect((await onT3())?.guestNewsAt).toBe(t.clock.now().toISOString())
    await company.owner.call(orderingApi.guestSeen, { params: { id: placed.orderId } })
    expect((await onT3())?.guestNewsAt ?? null).toBeNull()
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
