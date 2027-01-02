import { floorApi, insightsApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>

async function dine(tableIds: string[], pizzas: number) {
  const order = await co.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds, covers: 2 },
  })
  const full = await co.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: pizzas * 1_000 }], send: true },
  })
  const checkId = full.checks[0]?.id as string
  const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  await co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: newId(), method: 'cash', amountFils: check.cashDueFils },
  })
  await t.drainEvents()
}

const ask = () =>
  co.owner.call(insightsApi.seats, {
    query: { from: '2027-01-01', to: '2027-01-02', branchId: co.branchId },
  })

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  menu = await seedMenu(t, co)
  await co.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 3, seats: 4 }] } })
  await co.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
  const tables = (await co.owner.call(floorApi.listTables)).map((x) => x.id)
  await dine([tables[0] as string], 3)
  await dine([tables[1] as string, tables[2] as string], 1)
}, 120_000)
afterAll(() => t.close())

describe('what a seat earns', () => {
  it('adds the tables up to the sales report by table, to the fils', async () => {
    const answer = await ask()
    const report = await co.owner.call(insightsApi.report, {
      params: { report: 'tables' },
      query: { from: '2027-01-01', to: '2027-01-02', compare: 'none' },
    })
    const net = report.totals[report.columns.findIndex((c) => c.key === 'net')]
    expect(answer.onTablesFils + answer.unknownTableFils).toBe(net)
    expect(answer.tables.reduce((n, x) => n + x.netFils, 0)).toBe(answer.onTablesFils)
    expect(answer.areas[0]?.netFils).toBe(answer.onTablesFils)
    expect(answer).toMatchObject({ days: 1, seats: 12 })
    const best = answer.tables[0]
    expect(best).toMatchObject({
      bills: 1,
      guests: 2,
      seats: 4,
      perSeatDayFils: Math.round((best?.netFils ?? 0) / 4),
    })
    // 1 January 2027 was a Friday, noon in Dubai.
    expect(answer.slots).toEqual([
      { weekday: 5, hour: 12, perSeatFils: Math.round(answer.onTablesFils / 12) },
    ])
    // Too few days to point at a table.
    expect(answer.tables.every((x) => !x.weak)).toBe(true)
  })

  it('is not shown to a waiter or another company', async () => {
    const waiter = await t.person(co, 'waiter')
    await expect(
      waiter.call(insightsApi.seats, {
        query: { from: '2027-01-01', to: '2027-01-02', branchId: co.branchId },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    await expect(
      other.owner.call(insightsApi.seats, {
        query: { from: '2027-01-01', to: '2027-01-02', branchId: co.branchId },
      }),
    ).rejects.toThrow()
  })
})
