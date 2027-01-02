import { BookingRules, floorApi, orderingApi, paymentsApi, reservationsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

/** A deposit larger than the bill: staff are told to give the rest back, and the guest sees what became of it. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 100_000 } })
})

const deposits = () => company.owner.call(paymentsApi.deposits)
const toGiveBack = async () => (await company.owner.call(paymentsApi.till)).depositsToReturn
const payWithDeposit = async (checkId: string) => {
  const view = await company.owner.call(paymentsApi.check, { params: { id: checkId } })
  const held = view.deposits[0]
  await company.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: newId(), method: 'deposit', amountFils: view.openFils, depositId: held?.id ?? '' },
  })
  return view.openFils
}

describe('a deposit larger than the bill', () => {
  it('is to be given back once the bill is paid, until it is', async () => {
    await company.owner.call(paymentsApi.takeDeposit, {
      body: { paymentId: newId(), method: 'cash', amountFils: 40_000, detail: 'Omar, Friday' },
    })
    expect(await toGiveBack()).toBe(0)
    expect(await deposits()).toMatchObject([{ toReturn: false }])

    const order = await counterOrder(company.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    const used = await payWithDeposit(order.checkId)
    const [left] = await deposits()
    expect(left).toMatchObject({ leftFils: 40_000 - used, toReturn: true })
    expect(await toGiveBack()).toBe(1)

    await company.owner.call(paymentsApi.refundDeposit, {
      params: { id: left?.id ?? '' },
      body: { refundId: newId(), reason: 'Bill was smaller', cardDone: false },
    })
    expect(await toGiveBack()).toBe(0)
  })

  it('says which booking it is of, and the guest’s page says what was used and what comes back', async () => {
    await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
    await company.owner.call(reservationsApi.saveRules, {
      body: BookingRules.parse({
        online: true,
        deposits: [
          { minParty: 2, depositPerGuestFils: 20_000, noShowFeePerGuestFils: 1_000, lateCancelHours: 2 },
        ],
      }),
    })
    const guest = t.anonymous()
    const { token } = await guest.call(reservationsApi.onlineBook, {
      params: { branchId: company.branchId },
      body: {
        date: '2027-01-01',
        time: '20:00',
        partySize: 2,
        name: 'Layla',
        phone: '050 123 4567',
        language: 'en',
        marketingConsent: false,
        requestKey: newId(),
      },
    })
    const { payUrl } = await guest.call(reservationsApi.myDeposit, { params: { token } })
    await payOnline(t, payUrl)
    await t.drainEvents()
    expect(await deposits()).toMatchObject([
      { who: 'Layla', forAt: '2027-01-01T16:00:00.000Z', toReturn: false },
    ])

    t.clock.set('2027-01-01T16:00:00Z')
    const day = await company.owner.call(reservationsApi.day, { query: {} })
    await company.owner.call(reservationsApi.setStatus, {
      params: { id: day.reservations[0]?.id ?? '' },
      body: { action: 'seat' },
    })
    await t.drainEvents()
    const [open] = (await company.owner.call(orderingApi.board)).orders
    const order = await company.owner.call(orderingApi.addLines, {
      params: { id: open?.id ?? '' },
      body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
    })
    const used = await payWithDeposit(order.checks[0]?.id ?? '')
    await t.drainEvents()
    expect(await toGiveBack()).toBe(1)
    const page = await guest.call(reservationsApi.myBooking, { params: { token } })
    expect(page).toMatchObject({
      depositPaidFils: 40_000,
      depositUsedFils: used,
      depositBackFils: 40_000 - used,
    })
  })
})
