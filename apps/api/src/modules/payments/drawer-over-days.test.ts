import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

// A drawer left open past closing time: its money is counted with the day it was opened, and the reports say so.

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('keeps each day report adding up, and names the drawer still open', async () => {
  t.clock.set('2027-01-02T10:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  const manager = await t.person(company, 'manager', { name: 'Mansour' })
  const cashier = await t.person(company, 'cashier', { name: 'Asha' })
  const sell = async (who: typeof cashier) => {
    const order = await counterOrder(who, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    await who.call(paymentsApi.pay, {
      params: { id: order.checkId },
      body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: order.totalFils },
    })
    return order.totalFils
  }
  const report = (day: string) => company.owner.call(paymentsApi.dayReport, { params: { day } })
  const adds = (r: Awaited<ReturnType<typeof report>>) => {
    const c = r.cash
    return (
      c.floatFils +
      c.salesFils +
      c.tipsFils -
      c.refundsFils +
      c.payInFils -
      c.payOutFils -
      c.droppedFils -
      c.foreignFils
    )
  }

  await manager.call(paymentsApi.openShift, { body: { drawer: 'Pool bar', floatFils: 20_000 } })
  const first = await sell(manager)
  // The next day: the pool bar was never closed, and sells again.
  t.clock.set('2027-01-03T10:00:00Z')
  const second = await sell(manager)
  await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 50_000 } })
  const third = await sell(cashier)

  const open = [{ drawer: 'Pool bar', userName: 'Mansour', businessDay: '2027-01-02' }]
  const dayOne = await report('2027-01-02')
  expect(dayOne.cash.expectedFils).toBe(20_000 + first + second)
  expect(adds(dayOne)).toBe(dayOne.cash.expectedFils)
  expect(dayOne.openDrawers).toEqual(open)
  // A count of some drawers set against what all should hold would look like money missing.
  expect(dayOne.cash.countedFils).toBeNull()

  const dayTwo = await report('2027-01-03')
  expect(dayTwo.cash.expectedFils).toBe(50_000 + third)
  expect(adds(dayTwo)).toBe(dayTwo.cash.expectedFils)
  expect(dayTwo.openDrawers).toEqual([
    ...open,
    { drawer: 'Till 1', userName: 'Asha', businessDay: '2027-01-03' },
  ])
  // Sold on the 3rd, counted with the 2nd.
  expect(dayTwo.cashInOtherDaysFils).toBe(second)
  expect(dayOne.cashInOtherDaysFils).toBe(0)
  // What was taken is still by the day it was taken.
  expect(dayTwo.taken).toMatchObject([{ method: 'cash', amountFils: second + third }])
})
