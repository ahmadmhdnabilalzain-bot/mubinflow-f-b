import { orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** Curbside and drive-thru: a takeaway that is handed to a car (7.1.1). */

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

describe('orders handed to a car', () => {
  it('keeps the car on the order and the kitchen ticket, and says when it is here', async () => {
    const opened = await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'takeaway', handover: 'curbside', car: 'White Patrol 4821' },
    })
    expect(opened).toMatchObject({ handover: 'curbside', car: 'White Patrol 4821', carHereAt: null })
    await company.owner.call(orderingApi.addLines, {
      params: { id: opened.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
    const here = await company.owner.call(orderingApi.updateOrder, {
      params: { id: opened.id },
      body: { carHere: true },
    })
    expect(here.carHereAt).not.toBeNull()

    const board = await company.owner.call(orderingApi.board)
    expect(board.orders.find((o) => o.id === opened.id)).toMatchObject({
      handover: 'curbside',
      car: 'White Patrol 4821',
      carHereAt: here.carHereAt,
    })
    const kitchen = await company.owner.call(orderingApi.kitchen, { query: {} })
    expect(kitchen.tickets.find((k) => k.orderId === opened.id)).toMatchObject({
      handover: 'curbside',
      car: 'White Patrol 4821',
    })
  })

  it('is not for a table, and nothing is said of a car without one', async () => {
    await expect(
      company.owner.call(orderingApi.openOrder, {
        body: { channel: 'waiter', tableIds: [tables.T1], handover: 'drive_thru' },
      }),
    ).rejects.toMatchObject({ code: 'handover_at_table' })
    const plain = await company.owner.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
    expect(plain.handover).toBeNull()
    await expect(
      company.owner.call(orderingApi.updateOrder, { params: { id: plain.id }, body: { carHere: true } }),
    ).rejects.toMatchObject({ code: 'no_car_expected' })
  })
})
