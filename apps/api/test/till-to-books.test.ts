import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { books, counterOrder, giveTrn } from './payments-fixture.ts'

// An evening at the till, followed to the trial balance: cash, a card, tips, money back, the drawer, the payout.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('from the till to the books', () => {
  it('accounts for every fil', async () => {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    await giveTrn(company)
    const till = company.owner
    const id = () => crypto.randomUUID()

    const shift = await till.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 30_000 } })
    const order = () =>
      counterOrder(till, [
        { menuItemId: menu.items.margherita, qty: 1_000 },
        { menuItemId: menu.items.latte, qty: 1_000 },
      ])

    // Part by card with a tip, the rest in cash.
    const split = await order()
    const cardId = id()
    await till.call(paymentsApi.startCard, {
      params: { id: split.checkId },
      body: { paymentId: cardId, amountFils: 3_000, tipFils: 300 },
    })
    await till.call(paymentsApi.cardResult, { params: { id: cardId }, body: { result: 'approved' } })
    const due = (await till.call(paymentsApi.check, { params: { id: split.checkId } })).cashDueFils
    await till.call(paymentsApi.pay, {
      params: { id: split.checkId },
      body: { paymentId: id(), method: 'cash', amountFils: due, tipFils: 200 },
    })

    // A second bill in cash, then given back in full.
    const returned = await order()
    const cash = (await till.call(paymentsApi.check, { params: { id: returned.checkId } })).cashDueFils
    const { invoiceId } = await till.call(paymentsApi.pay, {
      params: { id: returned.checkId },
      body: { paymentId: id(), method: 'cash', amountFils: cash },
    })
    await till.call(paymentsApi.refund, {
      params: { id: invoiceId as string },
      body: { refundId: id(), reason: 'Left before eating' },
    })

    const inDrawer = 30_000 + due + 200
    const counted = await till.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 1, count: inDrawer }] },
    })
    expect(counted.differenceFils).toBe(0)
    await till.call(paymentsApi.closeShift, { params: { id: shift.id }, body: { toSafeFils: due } })

    const [waiting] = await till.call(paymentsApi.unsettled, {
      query: { method: 'card', until: '2027-01-01' },
    })
    await till.call(paymentsApi.recordSettlement, {
      params: { id: id() },
      body: {
        method: 'card',
        provider: 'Card company',
        date: '2027-01-01',
        feeFils: 60,
        feeVatFils: 3,
        netFils: 3_300 - 63,
        paymentIds: [waiting?.id as string],
      },
    })
    await t.drainEvents()
    const b = await books(company, '2027-01-01')

    expect(Object.values(b).reduce((sum, x) => sum + x, 0)).toBe(0)
    expect(b['Cash in the tills']).toBe(inDrawer - due)
    // The float came out of the safe and the takings went back in.
    expect(b['Cash in the safe']).toBe(due - 30_000)
    expect(b['Tips belonging to staff']).toBe(-500)
    expect(b.Bank).toBe(3_300 - 63)
    expect(b['Bills not yet matched to a payment']).toBeUndefined()
    expect(b['Cash over or short']).toBeUndefined()
    const day = await till.call(paymentsApi.dayReport, { params: { day: '2027-01-01' } })
    expect(day.cash).toMatchObject({ expectedFils: inDrawer, refundsFils: cash, tipsFils: 200 })
  })
})
