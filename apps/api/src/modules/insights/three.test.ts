import {
  catalogApi,
  floorApi,
  insightsApi,
  ledgerApi,
  paymentsApi,
  purchasingApi,
  stockApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>
let shiftId: string

const three = () => co.owner.call(insightsApi.today, { query: {} })

/** One bill at 13:00 on a day, paid as asked. */
async function sell(
  day: string,
  pizzas: number,
  method: 'cash' | 'house_account' = 'cash',
  accountId?: string,
) {
  t.clock.set(`${day}T09:00:00Z`)
  const opened = await co.owner
    .call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    .catch(() => null)
  if (opened) shiftId = opened.id
  const { checkId } = await counterOrder(co.owner, [
    { menuItemId: menu.items.margherita, qty: pizzas * 1_000 },
  ])
  const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  await co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: {
      paymentId: id(),
      method,
      amountFils: method === 'cash' ? check.cashDueFils : check.openFils,
      ...(accountId ? { accountId, detail: 'Creek Offices' } : {}),
    },
  })
  await t.drainEvents()
}

/** Counts the open drawer, this much short of what should be in it, and closes the shift. */
async function closeDrawer(shortFils: number) {
  const drawers = (await co.owner.call(insightsApi.home, { query: {} })).drawers
  const expectedFils = drawers?.[0]?.expectedFils ?? 0
  await co.owner.call(paymentsApi.countShift, {
    params: { id: shiftId },
    body: { notes: [{ fils: 25, count: (expectedFils - shortFils) / 25 }] },
  })
  await co.owner.call(paymentsApi.closeShift, {
    params: { id: shiftId },
    body: { toSafeFils: 0, reason: 'Counted twice' },
  })
  await t.drainEvents()
}

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  menu = await seedMenu(t, co)
  await co.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
}, 120_000)
afterAll(() => t.close())

describe('three things today', () => {
  it('has nothing to say to a venue that has only just started', async () => {
    t.clock.set('2027-01-01T09:00:00Z')
    expect(await three()).toEqual({ things: [], more: 0 })
  })

  it('ranks what is owed, what a price is worth and what is missing from the drawer', async () => {
    const accountId = id()
    await co.owner.call(ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Creek Offices', limitFils: 500_000, termsDays: 7 },
    })
    await sell('2027-01-01', 20, 'house_account', accountId)
    for (const day of ['02', '03', '04', '05', '06', '07', '08']) await sell(`2027-01-${day}`, 3)
    // The shift of the 9th is its own, so that the count at its end is yesterday's.
    await closeDrawer(0)
    await sell('2027-01-09', 3)

    // A recipe that takes far more than the venue aims for.
    const flour = id()
    await co.owner.call(stockApi.saveIngredient, {
      params: { id: flour },
      body: { name: 'Pizza flour', category: 'dry', baseUnit: 'g' },
    })
    const supplierId = id()
    await co.owner.call(purchasingApi.saveSupplier, {
      params: { id: supplierId },
      body: { name: 'Gulf Foods' },
    })
    await co.owner.call(purchasingApi.postBill, {
      body: {
        supplierId,
        number: 'F-1',
        date: '2027-01-09',
        receiveNow: true,
        lines: [
          {
            account: 'stock',
            description: 'Flour',
            ingredientId: flour,
            qty: 100_000_000,
            netFils: 40_000,
            vatFils: 0,
          },
        ],
      },
    })
    await t.drainEvents()
    await co.owner.call(stockApi.saveRecipe, {
      params: { kind: 'item', id: menu.items.margherita },
      body: { outputQty: 1_000, lines: [{ ingredientId: flour, qty: 5_000_000 }] },
    })

    // The drawer of the 9th is counted 50 dirhams short.
    await closeDrawer(5_000)
    // Ten days later the office has not paid, and yesterday's drawer was short.
    t.clock.set('2027-01-10T06:00:00Z')
    const first = await three()
    expect(first.things.map((x) => x.kind).sort()).toEqual(['cash_short', 'collect', 'raise_price'])
    expect(first.things.map((x) => x.worthFils)).toEqual(
      [...first.things.map((x) => x.worthFils)].sort((a, b) => b - a),
    )

    // With one branch, naming it changes nothing: what the company is owed still counts.
    const named = await co.owner.call(insightsApi.today, { query: { branchId: co.branchId } })
    expect(named).toEqual(first)

    // Every figure is the one its own page shows.
    const owed = (await co.owner.call(ledgerApi.houseAccounts))[0]
    const collect = first.things.find((x) => x.kind === 'collect')
    expect(collect?.worthFils).toBe(owed?.overdueFils)
    const advised = (await co.owner.call(insightsApi.suggestedActions)).actions[0]
    const price = first.things.find((x) => x.kind === 'raise_price')
    expect(price).toMatchObject({
      worthFils: advised?.worthFils,
      priceFils: advised?.newPriceFils,
      menuItemId: menu.items.margherita,
    })
    expect(first.things.find((x) => x.kind === 'cash_short')?.worthFils).toBe(5_000)
  })

  it('leaves a thing until tomorrow, and drops it once it is done', async () => {
    const before = await three()
    const cash = before.things.find((x) => x.kind === 'cash_short')
    await co.owner.call(insightsApi.putOffToday, { body: { key: cash?.key ?? '' } })
    expect((await three()).things.map((x) => x.kind)).not.toContain('cash_short')
    // Only for who said so: nobody can hide a short drawer from somebody else.
    const manager = await t.person(co, 'manager')
    const theirs = await manager.call(insightsApi.today, { query: { branchId: co.branchId } })
    expect(theirs.things.map((x) => x.kind)).toContain('cash_short')

    const price = before.things.find((x) => x.kind === 'raise_price')
    await co.owner.call(insightsApi.raisePrice, {
      body: { menuItemId: menu.items.margherita, priceFils: price?.priceFils ?? 0 },
    })
    const after = await three()
    expect(after.things.map((x) => x.kind)).toEqual(['collect'])
    expect(
      (await co.owner.call(catalogApi.getItem, { params: { id: menu.items.margherita } })).priceFils,
    ).toBe(price?.priceFils)
  })

  it('shows a dish that is off sale with what it usually sells by now', async () => {
    // 10 January is a Sunday. Four earlier Sundays are needed to judge: one is known, the 3rd.
    t.clock.set('2027-01-10T08:00:00Z')
    await co.owner.call(catalogApi.setAvailability, {
      body: { itemId: menu.items.margherita, action: 'sold_out', for: 'manual' },
    })
    await t.drainEvents()
    t.clock.set('2027-01-10T11:00:00Z')
    const off = (await three()).things.find((x) => x.kind === 'sold_out')
    const lost = await co.owner.call(insightsApi.lost, { query: { from: '2027-01-10', to: '2027-01-10' } })
    expect(off?.worthFils).toBe(lost.dishes[0]?.fils)
  })

  it('shows each person only what they may see, and nothing to a waiter', async () => {
    const waiter = await t.person(co, 'waiter')
    await expect(waiter.call(insightsApi.today, { query: {} })).rejects.toMatchObject({ code: 'forbidden' })
    await expect(waiter.call(insightsApi.putOffToday, { body: { key: 'cash_short' } })).rejects.toMatchObject(
      { code: 'forbidden' },
    )
  })
})
