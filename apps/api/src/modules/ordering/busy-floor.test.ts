import { NOTICE_KINDS, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { openForReservation } from './application/events.ts'
import { kitchenFull } from './application/pace.ts'

/** What a busy evening needs (7.2.10, 7.2.12, 7.2.13, 7.6.8). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  const settings = await company.owner.call(orderingApi.settings)
  await company.owner.call(orderingApi.saveSettings, {
    body: { ...settings, orderWaitMinutes: 12, busyTickets: 2 },
  })
})
afterAll(() => t.close())

const board = async (orderId: string) =>
  (await company.owner.call(orderingApi.board)).orders.find((o) => o.id === orderId)
const seat = (table: string) =>
  company.owner.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [table] } })
const sendLatte = (orderId: string) =>
  company.owner.call(orderingApi.addLines, {
    params: { id: orderId },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
  })

describe('a call from a table', () => {
  it('has its own words on a locked phone, and can be switched off by itself', () => {
    expect(NOTICE_KINDS['ordering.guest_call']?.permission).toBe('ordering.take_orders')
    expect(NOTICE_KINDS['ordering.guest_bill']?.ar).toBeTruthy()
  })
})

describe('a table that has not ordered', () => {
  it('is pointed out after the minutes set, and no longer once it orders', async () => {
    const order = await seat(tables.T1)
    expect((await board(order.id))?.waiting).toBeNull()
    t.clock.advance({ minutes: 13 })
    expect((await board(order.id))?.waiting).toBe('order')
    await sendLatte(order.id)
    expect((await board(order.id))?.waiting).toBeNull()
  })
})

describe('a table that has to leave by a time', () => {
  it('takes it from the booking or from staff, and says when it is over', async () => {
    const reservationId = crypto.randomUUID()
    const now = t.clock.now()
    await t.as(company, (ctx) =>
      openForReservation(ctx, {
        reservationId,
        tableIds: [tables.T2],
        partySize: 4,
        name: 'Noura',
        guestId: null,
        at: now.toISOString(),
        durationMinutes: 90,
      } as never),
    )
    const seated = (await company.owner.call(orderingApi.board)).orders.find((o) =>
      o.tableIds.includes(tables.T2),
    )
    expect(seated?.leaveBy).toBe(new Date(now.getTime() + 90 * 60_000).toISOString())
    expect(seated?.overTime).toBe(false)
    t.clock.advance({ minutes: 91 })
    expect((await board(seated?.id ?? ''))?.overTime).toBe(true)
    const later = new Date(t.clock.now().getTime() + 30 * 60_000).toISOString()
    await company.owner.call(orderingApi.updateOrder, {
      params: { id: seated?.id ?? '' },
      body: { leaveBy: later },
    })
    expect(await board(seated?.id ?? '')).toMatchObject({ leaveBy: later, overTime: false })
  })
})

describe('a full kitchen', () => {
  it('counts as busy once as many tickets are being made as set', async () => {
    await t.as(company, async (ctx) => {
      await ctx.tx.updateTable('ordering.ticket').set({ state: 'served' }).execute()
    })
    const full = () => t.as(company, (ctx) => kitchenFull(ctx))
    const order = await seat(tables.T3)
    await sendLatte(order.id)
    expect(await full()).toBe(false)
    await sendLatte(order.id)
    expect(await full()).toBe(true)
  })
})
