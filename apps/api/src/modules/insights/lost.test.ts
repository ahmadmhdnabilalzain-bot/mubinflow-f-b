import {
  catalogApi,
  floorApi,
  insightsApi,
  orderingApi,
  paymentsApi,
  reservationsApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
const DAY = '2027-01-08'

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>

const ask = (from = DAY, to = DAY) => co.owner.call(insightsApi.lost, { query: { from, to } })

const soldOut = async (action: 'sold_out' | 'available') => {
  await co.owner.call(catalogApi.setAvailability, { body: { itemId: menu.items.margherita, action } })
  await t.drainEvents()
}

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  menu = await seedMenu(t, co)
  await co.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] } })
}, 120_000)
afterAll(() => t.close())

describe('what was not sold', () => {
  it('is nothing when nothing happened', async () => {
    t.clock.set(`${DAY}T09:00:00Z`)
    expect(await ask()).toEqual({
      dishes: [],
      kitchen: { lines: 0, fils: 0 },
      tables: { parties: 0, guests: 0, fils: 0 },
      totalFils: 0,
    })
  })

  it('counts what a dish usually sells in the hours it was out', async () => {
    // Four pizzas between 13:00 and 14:00 the Friday before.
    t.clock.set('2027-01-01T09:30:00Z')
    await co.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    const { checkId } = await counterOrder(co.owner, [{ menuItemId: menu.items.margherita, qty: 4_000 }])
    const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
    await co.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: id(), method: 'cash', amountFils: check.cashDueFils },
    })
    await t.drainEvents()

    // Out from 13:00 to 14:00, said twice, which changes nothing.
    t.clock.set(`${DAY}T09:00:00Z`)
    await soldOut('sold_out')
    await soldOut('sold_out')
    t.clock.set(`${DAY}T10:00:00Z`)
    await soldOut('available')
    t.clock.set(`${DAY}T12:00:00Z`)
    const lost = await ask()
    expect(lost.dishes).toEqual([
      expect.objectContaining({ menuItemId: menu.items.margherita, minutesOut: 60, qty: 4_000 }),
    ])
    expect(lost.dishes[0]?.fils).toBeGreaterThan(0)
    expect(lost.totalFils).toBe(lost.dishes[0]?.fils)
    // The same money as four pizzas brought the week before.
    const week = await co.owner.call(insightsApi.report, {
      params: { report: 'items' },
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    const net = week.totals[week.columns.findIndex((c) => c.key === 'net')]
    expect(week.columns.map((c) => c.key)).toContain('net')
    expect(lost.dishes[0]?.fils).toBe(net)
    expect((await ask('2027-01-02', '2027-01-07')).dishes).toEqual([])
  })

  it('counts food cancelled after the kitchen kept it past its time, not food cancelled at once', async () => {
    t.clock.set(`${DAY}T13:00:00Z`)
    const order = await co.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const full = await co.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        lines: [
          { menuItemId: menu.items.margherita, qty: 1_000 },
          { menuItemId: menu.items.margherita, qty: 1_000 },
        ],
        send: true,
      },
    })
    const [first, second] = full.lines
    const cancel = (lineId: string) =>
      co.owner.call(orderingApi.cancelLine, {
        params: { id: lineId },
        body: { reason: 'Guest would not wait', made: false },
      })
    await cancel(first?.id as string)
    expect((await ask()).kitchen.lines).toBe(0)
    t.clock.set(`${DAY}T13:45:00Z`)
    await cancel(second?.id as string)
    const lost = await ask()
    expect(lost.kitchen.lines).toBe(1)
    expect(lost.kitchen.fils).toBeGreaterThan(0)
  })

  it('counts a party that waited for a table and left', async () => {
    t.clock.set(`${DAY}T14:00:00Z`)
    const party = await co.owner.call(reservationsApi.addToWaitlist, {
      body: { partySize: 3, name: 'Guest', phone: '0501234567' },
    })
    await co.owner.call(reservationsApi.setStatus, { params: { id: party.id }, body: { action: 'cancel' } })
    const lost = await ask()
    expect(lost.tables).toMatchObject({ parties: 1, guests: 3 })
    // No bill at a table yet, so what a guest spends is not known and no figure is made up.
    expect(lost.tables.fils).toBeNull()
  })
})
