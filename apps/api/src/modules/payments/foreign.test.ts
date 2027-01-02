import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

/**
 * Notes of another currency: taken at the owner's rate rounded down to the coin, change in dirhams, and counted by
 * themselves when the shift closes.
 */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>
let shiftId: string
const TODAY = '2027-01-01'
const id = () => crypto.randomUUID()
// 1 US dollar is 3.6725 dirhams.
const USD = { code: 'USD' as const, rateMicros: 3_672_500 }

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  cashier = await t.person(company, 'cashier')
  manager = await t.person(company, 'manager')
  await company.owner.call(paymentsApi.saveTillSettings, {
    body: { coinFils: 25, explainAboveFils: 100, terminal: 'manual', currencies: [USD] },
  })
  shiftId = (await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })).id
})

/** A margherita: 45.00. */
const order = () => counterOrder(cashier, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
const payUsd = (checkId: string, amountFils: number, minor: number, extra = {}) =>
  cashier.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method: 'cash', amountFils, foreign: { currency: 'USD', minor }, ...extra },
  })
const report = () => manager.call(paymentsApi.shiftReport, { params: { id: shiftId } })
const count = (dirhams: number, dollars: number) =>
  cashier.call(paymentsApi.countShift, {
    params: { id: shiftId },
    body: { notes: [{ fils: 1, count: dirhams }], foreign: [{ currency: 'USD', minor: dollars }] },
  })
const closeBooks = async () => {
  await t.drainEvents()
  return books(company, TODAY)
}

describe('foreign cash', () => {
  it('is taken at the rate, gives change in dirhams and is expected apart from them', async () => {
    const bill = await order()
    // 20 dollars are 73.45, taken as 73.25: the till has no smaller coin than 25 fils.
    const paid = await payUsd(bill.checkId, 4_500, 2_000)
    expect(paid.changeFils).toBe(2_825)
    const { cash } = await report()
    expect(cash).toMatchObject({
      salesFils: 4_500,
      foreignFils: 7_325,
      foreign: [{ currency: 'USD', minor: 2_000, fils: 7_325 }],
      // 200.00 in the drawer, less the change given out of it.
      expectedFils: 17_175,
    })
    expect((await cashier.call(paymentsApi.till, {})).foreignHeld).toEqual(['USD'])
    const listed = await manager.call(paymentsApi.list, { query: { from: TODAY, to: TODAY } })
    expect(listed[0]).toMatchObject({ method: 'cash', amountFils: 4_500, detail: 'USD 20.00' })
  })

  it('can pay a part, and refuses too little or a currency the owner does not take', async () => {
    const bill = await order()
    await expect(payUsd(bill.checkId, 4_500, 1_000)).rejects.toMatchObject({ code: 'not_enough_cash' })
    await expect(
      cashier.call(paymentsApi.pay, {
        params: { id: bill.checkId },
        body: {
          paymentId: id(),
          method: 'cash',
          amountFils: 4_500,
          foreign: { currency: 'EUR', minor: 5_000 },
        },
      }),
    ).rejects.toMatchObject({ code: 'currency_not_taken' })
    // 10 dollars are 36.50 of the 45.00; the rest in dirhams.
    await expect(payUsd(bill.checkId, 3_650, 1_000)).resolves.toMatchObject({ openFils: 850, changeFils: 0 })
  })

  it('is counted by itself, blind, and the books come out exact', async () => {
    await payUsd((await order()).checkId, 4_500, 2_000)
    const right = await count(17_175, 2_000)
    expect(right).toEqual({
      countedFils: 17_175,
      foreignCountedFils: 7_325,
      differenceFils: 0,
      needsReason: false,
      mayTakeOver: expect.any(Array),
    })
    const closed = await cashier.call(paymentsApi.closeShift, {
      params: { id: shiftId },
      body: { toSafeFils: 0 },
    })
    expect(closed.countedCashFils).toBe(closed.expectedCashFils)
    const ledger = await closeBooks()
    // The dollars go to the safe at their value; the dirhams stay in the drawer.
    expect(ledger['Cash in the tills']).toBe(17_175)
    expect(ledger['Cash in the safe']).toBe(-20_000 + 7_325)
    expect(ledger['Cash over or short']).toBeUndefined()
  })

  it('shows dollars that are missing', async () => {
    await payUsd((await order()).checkId, 4_500, 2_000)
    const short = await count(17_175, 1_000)
    expect(short).toMatchObject({ foreignCountedFils: 3_663, differenceFils: -3_662, needsReason: true })
    await expect(
      cashier.call(paymentsApi.closeShift, { params: { id: shiftId }, body: { toSafeFils: 0 } }),
    ).rejects.toMatchObject({ code: 'reason_required' })
    await cashier.call(paymentsApi.closeShift, {
      params: { id: shiftId },
      body: { toSafeFils: 0, reason: 'A note is missing' },
    })
    const ledger = await closeBooks()
    expect(ledger['Cash in the tills']).toBe(17_175)
    expect(ledger['Cash over or short']).toBe(3_662)
  })

  it('must be counted again when more came in after the count', async () => {
    await payUsd((await order()).checkId, 4_500, 2_000)
    await count(17_175, 2_000)
    await payUsd((await order()).checkId, 4_500, 2_000)
    await expect(
      cashier.call(paymentsApi.closeShift, { params: { id: shiftId }, body: { toSafeFils: 0 } }),
    ).rejects.toMatchObject({ code: 'count_again' })
  })

  it('does not take a currency twice in the settings', async () => {
    await expect(
      company.owner.call(paymentsApi.saveTillSettings, {
        body: { coinFils: 25, explainAboveFils: 100, terminal: 'manual', currencies: [USD, USD] },
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' })
  })
})
