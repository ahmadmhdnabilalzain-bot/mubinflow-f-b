import {
  reservationsApi as api,
  BookingRules,
  floorApi,
  guestsApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { giveTrn, payOnline, useTestGateway } from './payments-fixture.ts'

// A booking followed to the trial balance: a deposit paid from home, a gift card bought, both used on the bill.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('from a booking to the books', () => {
  it('accounts for every fil of the deposit and the card', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const { owner, branchId } = company
    const menu = await seedMenu(t, company)
    await giveTrn(company)
    await useTestGateway(company)
    await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
    await owner.call(api.saveRules, {
      body: BookingRules.parse({
        online: true,
        deposits: [
          { minParty: 2, depositPerGuestFils: 1_000, noShowFeePerGuestFils: 1_000, lateCancelHours: 2 },
        ],
      }),
    })
    const id = () => crypto.randomUUID()

    const guest = t.anonymous()
    const { token } = await guest.call(api.onlineBook, {
      params: { branchId },
      body: {
        date: '2027-01-01',
        time: '20:00',
        partySize: 2,
        name: 'Omar',
        phone: '050 123 4567',
        language: 'en',
        marketingConsent: false,
        requestKey: id(),
      },
    })
    const { payUrl } = await guest.call(api.myDeposit, { params: { token } })
    await payOnline(t, payUrl)

    await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    const card = await owner.call(paymentsApi.sellValue, {
      body: { paymentId: id(), kind: 'gift_card', amountFils: 10_000, method: 'cash' },
    })

    t.clock.set('2027-01-01T16:00:00Z')
    const day = await owner.call(api.day, { query: {} })
    await owner.call(api.setStatus, {
      params: { id: day.reservations[0]?.id as string },
      body: { action: 'seat' },
    })
    await t.drainEvents()
    const [open] = (await owner.call(orderingApi.board)).orders
    const order = await owner.call(orderingApi.addLines, {
      params: { id: open?.id as string },
      body: { lines: [{ menuItemId: menu.items.steak, qty: 300_000 }], send: true },
    })
    const checkId = order.checks[0]?.id as string
    const view = () => owner.call(paymentsApi.check, { params: { id: checkId } })
    const bill = await view()
    await owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: {
        paymentId: id(),
        method: 'deposit',
        depositId: bill.deposits[0]?.id as string,
        amountFils: 2_000,
      },
    })
    const rest = (await view()).freeFils
    const fromCard = Math.min(rest, 10_000)
    await owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: id(), method: 'gift_card', code: card.code, amountFils: fromCard },
    })
    const due = (await view()).cashDueFils
    if (due > 0) {
      await owner.call(paymentsApi.pay, {
        params: { id: checkId },
        body: { paymentId: id(), method: 'cash', amountFils: due },
      })
    }

    await t.drainEvents()
    const { trialBalance } = await owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    const books = Object.fromEntries(
      trialBalance
        .filter((a) => a.debitFils !== a.creditFils)
        .map((a) => [a.name, a.debitFils - a.creditFils]),
    )
    expect(books['Guest deposits not yet used']).toBeUndefined()
    expect(books['Bills not yet matched to a payment']).toBeUndefined()
    expect(books['Online payments on the way to the bank']).toBe(2_000)
    expect(books['Cash in the tills']).toBe(10_000 + due)
    const left = await owner.call(guestsApi.checkValue, { body: { code: card.code } })
    expect(books['Gift cards and passes not yet used'] ?? 0).toBe(0 - left.balance || 0)
    expect(left.balance).toBe(10_000 - fromCard)
    expect(Object.values(books).reduce((sum, fils) => sum + fils, 0)).toBe(0)
  })
})
