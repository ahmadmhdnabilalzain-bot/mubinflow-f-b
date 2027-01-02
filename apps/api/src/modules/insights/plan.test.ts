import { floorApi, identityApi, insightsApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>

const ask = (query: Record<string, number> = {}) => co.owner.call(insightsApi.plan, { query })

/** One paid sale of pizzas at a UAE hour of a day. */
async function sell(day: string, hour: number, pizzas: number) {
  t.clock.set(`${day}T${String(hour - 4).padStart(2, '0')}:00:00Z`)
  await co.owner
    .call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    .catch(() => null)
  const { checkId } = await counterOrder(co.owner, [
    { menuItemId: menu.items.margherita, qty: pizzas * 1_000 },
  ])
  const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  await co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: crypto.randomUUID(), method: 'cash', amountFils: check.cashDueFils },
  })
  await t.drainEvents()
}

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  menu = await seedMenu(t, co)
  await co.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] } })
  await sell('2027-01-08', 12, 2)
  await sell('2027-01-08', 20, 6)
  t.clock.set('2027-01-09T09:00:00Z')
}, 120_000)
afterAll(() => t.close())

describe('plans from the venue’s own figures', () => {
  it('starts from four weeks of the books and reads the hours from what sold', async () => {
    const plan = await ask()
    expect(plan).toMatchObject({ from: '2026-12-12', to: '2027-01-08', tradingDays: 1 })
    expect(plan).toMatchObject({ opensAt: 12, closesAt: 21, hours: null, wages: null, newBranch: null })
    expect(plan.weeks.salesFils).toBeGreaterThan(0)
    const books = plan.weeks
    expect(books.leftFils).toBe(books.salesFils - books.foodFils - books.staffFils - books.otherFils)
  })

  it('guesses no sales for an earlier hour, and counts what is given up by opening later', async () => {
    const { weeks } = await ask()
    // Two of the eight pizzas sold in the first hour.
    const earlier = await ask({ opensAt: 11 })
    expect(earlier.hours).toMatchObject({
      from: 'unknown',
      opensAt: 11,
      changeFils: null,
      salesChangeFils: null,
    })
    const later = await ask({ opensAt: 13 })
    expect(later.hours).toMatchObject({ from: 'actual', salesChangeFils: -Math.round(weeks.salesFils / 4) })
    expect((await ask({ opensAt: 12 })).hours).toBeNull()
  })

  it('makes a second branch out of the first, with its own rent', async () => {
    const { weeks } = await ask()
    const plan = await ask({ sizeBp: 5_000, otherFils: 0, setUpFils: 1_000_000 })
    expect(plan.newBranch?.salesFils).toBe(Math.round(weeks.salesFils / 2))
    expect(plan.newBranch?.paybackMonths).toBeGreaterThan(0)
  })

  it('is kept from people who may not see the books', async () => {
    const waiter = await t.person(co, 'waiter')
    await expect(waiter.call(insightsApi.plan, { query: {} })).rejects.toThrow('forbidden')
    expect((await co.owner.call(identityApi.me)).branches.length).toBe(1)
  })
})
