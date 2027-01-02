import {
  reservationsApi as api,
  BookingRules,
  floorApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
  taxApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

// Deposits for bookings: paid by the guest on their own page, used on the bill, or kept as the fee they agreed to.
// The test clock starts on Friday 1 January 2027, 12:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const RULE = { minParty: 2, depositPerGuestFils: 5_000, noShowFeePerGuestFils: 4_000, lateCancelHours: 24 }
const DAY = '2027-01-03'

async function venue() {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 3, seats: 4 }] } })
  const menu: SeededMenu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(api.saveRules, { body: BookingRules.parse({ online: true, deposits: [RULE] }) })
  const guest = t.anonymous()
  const book = async () =>
    guest.call(api.onlineBook, {
      params: { branchId: company.branchId },
      body: {
        date: DAY,
        time: '20:00',
        partySize: 2,
        name: 'Omar',
        phone: '050 123 4567',
        language: 'en',
        marketingConsent: false,
        requestKey: crypto.randomUUID(),
      },
    })
  const mine = (token: string) => guest.call(api.myBooking, { params: { token } })
  const pay = async (token: string) => {
    const { payUrl } = await guest.call(api.myDeposit, { params: { token } })
    const back = await payOnline(t, payUrl)
    expect(back).toContain(`/book/manage/${token}`)
    await t.drainEvents()
  }
  const id = async () =>
    (await company.owner.call(api.day, { query: { date: DAY } })).reservations[0]?.id as string
  const books = async () => {
    await t.drainEvents()
    const { trialBalance } = await company.owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-01-05' },
    })
    return Object.fromEntries(
      trialBalance
        .filter((a) => a.debitFils !== a.creditFils)
        .map((a) => [a.name, a.debitFils - a.creditFils]),
    ) as Record<string, number>
  }
  const invoices = async () => (await company.owner.call(taxApi.listInvoices, { query: {} })).items
  return { company, menu, guest, book, mine, pay, id, books, invoices }
}

const HELD = 'Guest deposits not yet used'

describe('a deposit for a booking', () => {
  it('is paid by the guest on their own page, and said so', async () => {
    const v = await venue()
    const { token, booking } = await v.book()
    expect(booking).toMatchObject({ depositFils: 10_000, depositPaidFils: 0, canPay: true })
    await v.pay(token)
    expect(await v.mine(token)).toMatchObject({ depositPaidFils: 10_000, canPay: false })
    await expect(v.guest.call(api.myDeposit, { params: { token } })).rejects.toMatchObject({
      code: 'deposit_paid',
    })
    expect((await v.company.owner.call(api.day, { query: { date: DAY } })).reservations[0]).toMatchObject({
      depositPaidFils: 10_000,
    })
    expect((await v.books())[HELD]).toBe(-10_000)
  })

  it('opens one payment page however often the guest presses the button', async () => {
    const v = await venue()
    const { token } = await v.book()
    const a = await v.guest.call(api.myDeposit, { params: { token } })
    const b = await v.guest.call(api.myDeposit, { params: { token } })
    expect(b.payUrl).toBe(a.payUrl)
  })

  it('goes onto the bill when the party has eaten', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    const reservationId = await v.id()
    t.clock.set('2027-01-03T16:00:00Z')
    await v.company.owner.call(api.setStatus, { params: { id: reservationId }, body: { action: 'seat' } })
    await t.drainEvents()
    const board = await v.company.owner.call(orderingApi.board)
    const order = board.orders[0]
    const full = await v.company.owner.call(orderingApi.addLines, {
      params: { id: order?.id as string },
      body: { lines: [{ menuItemId: v.menu.items.steak, qty: 1_000 }], send: true },
    })
    const checkId = full.checks[0]?.id as string
    const view = await v.company.owner.call(paymentsApi.check, { params: { id: checkId } })
    expect(view.deposits).toMatchObject([{ leftFils: 10_000, matches: true }])
    await v.company.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'deposit',
        depositId: view.deposits[0]?.id as string,
        amountFils: Math.min(10_000, view.freeFils),
      },
    })
    expect((await v.books())[HELD] ?? 0).toBe(-(10_000 - Math.min(10_000, view.totalFils)) || 0)
  })
})

describe('the fee the guest agreed to', () => {
  const noShow = async (v: Awaited<ReturnType<typeof venue>>) => {
    t.clock.set('2027-01-03T18:00:00Z')
    await v.company.owner.call(api.setStatus, { params: { id: await v.id() }, body: { action: 'no_show' } })
    await t.drainEvents()
  }

  it('is kept from the deposit of a party that did not come, with a tax invoice, and the rest goes back', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    // The rule changes afterwards: this guest agreed to the old one.
    await v.company.owner.call(api.saveRules, {
      body: BookingRules.parse({
        online: true,
        deposits: [{ ...RULE, noShowFeePerGuestFils: 5_000, lateCancelHours: 72 }],
      }),
    })
    await noShow(v)
    const [invoice] = await v.invoices()
    expect(invoice).toMatchObject({ totalFils: 8_000 })
    const b = await v.books()
    expect(b[HELD]).toBeUndefined()
    // 8000 with VAT inside it; the other 2000 went back to the guest.
    expect(b['Online payments on the way to the bank']).toBe(8_000)
    expect(b['VAT collected on sales']).toBe(-381)
    expect(await v.mine(token)).toMatchObject({ depositPaidFils: 8_000, canPay: false })
    // Marked again, nothing more is taken.
    await noShow(v)
    expect(await v.invoices()).toHaveLength(1)
  })

  it('is not taken when the restaurant itself cancels late', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    t.clock.set('2027-01-03T06:00:00Z')
    await v.company.owner.call(api.setStatus, {
      params: { id: await v.id() },
      body: { action: 'cancel', waiveFee: true },
    })
    await t.drainEvents()
    expect(await v.invoices()).toHaveLength(0)
    const b = await v.books()
    expect(b[HELD]).toBeUndefined()
    expect(b['Online payments on the way to the bank']).toBeUndefined()
  })

  it('cannot be dodged by shrinking or moving the booking once it is late', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    t.clock.set('2027-01-03T08:00:00Z')
    for (const change of [
      { date: DAY, time: '20:00', partySize: 1 },
      { date: '2027-01-10', time: '20:00', partySize: 2 },
    ]) {
      await expect(v.guest.call(api.myChange, { params: { token }, body: change })).rejects.toMatchObject({
        code: 'too_late_online',
      })
    }
    expect(await v.mine(token)).toMatchObject({ canMove: false, canChange: true, noShowFeeFils: 8_000 })
  })

  it('takes the rest of the fee when more of the deposit arrives', async () => {
    const v = await venue()
    const { token } = await v.book()
    const reservationId = await v.id()
    const takeAtTill = async (amountFils: number) => {
      await v.company.owner.call(paymentsApi.takeDeposit, {
        body: { paymentId: crypto.randomUUID(), method: 'card', amountFils, detail: 'Omar', reservationId },
      })
      await t.drainEvents()
    }
    await takeAtTill(3_000)
    await noShow(v)
    await takeAtTill(7_000)
    const kept = (await v.invoices()).reduce((sum, i) => sum + i.totalFils, 0)
    expect(kept).toBe(8_000)
    expect(token).toBeTruthy()
  })

  it('is not taken from a guest who cancels in time, who gets the deposit back', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    await v.guest.call(api.myCancel, { params: { token } })
    await t.drainEvents()
    expect(await v.invoices()).toHaveLength(0)
    const b = await v.books()
    expect(b[HELD]).toBeUndefined()
    expect(b['Online payments on the way to the bank']).toBeUndefined()
    expect(await v.mine(token)).toMatchObject({ depositPaidFils: 0, canPay: false })
  })

  it('is taken from a cancellation that came too late', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    t.clock.set('2027-01-03T06:00:00Z')
    await v.company.owner.call(api.setStatus, { params: { id: await v.id() }, body: { action: 'cancel' } })
    await t.drainEvents()
    expect((await v.invoices())[0]).toMatchObject({ totalFils: 8_000 })
    expect((await v.books())['Online payments on the way to the bank']).toBe(8_000)
  })

  it('without a deposit paid, cannot be collected, and the staff are told', async () => {
    const v = await venue()
    await v.book()
    await noShow(v)
    expect(await v.invoices()).toHaveLength(0)
    const { items } = await v.company.owner.call(
      (await import('@mubinflow/contracts')).identityApi.listNotifications,
      { query: {} },
    )
    expect(items.map((n) => n.kind)).toContain('reservations.fee_not_collected')
  })

  it('is shown to the guest before they book', async () => {
    const v = await venue()
    const page = await v.guest.call(api.venue, { params: { branchId: v.company.branchId } })
    expect(page.deposits).toMatchObject([RULE])
  })
})

describe('bringing back, cancelling and no-shows are as they were promised', () => {
  /** Saturday 20:00 in Dubai is 16:00 UTC. */
  const START = '2027-01-03T16:00:00Z'
  const act = async (v: Awaited<ReturnType<typeof venue>>, action: 'no_show' | 'restore') => {
    await v.company.owner.call(api.setStatus, { params: { id: await v.id() }, body: { action } })
    await t.drainEvents()
  }

  it('records no no-show before the booked time and the grace after it', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    t.clock.set('2027-01-03T15:00:00Z')
    await expect(act(v, 'no_show')).rejects.toMatchObject({ code: 'no_show_early' })
    t.clock.set(new Date(Date.parse(START) + 14 * 60_000).toISOString())
    await expect(act(v, 'no_show')).rejects.toMatchObject({ code: 'no_show_early' })
    t.clock.set(new Date(Date.parse(START) + 15 * 60_000).toISOString())
    await act(v, 'no_show')
    expect(await v.mine(token)).toMatchObject({ status: 'no_show' })
  })

  it('refuses a cancellation that would keep more than the guest was shown', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    const shown = await v.mine(token)
    expect(shown).toMatchObject({ cancelKeptFils: 0, cancelBackFils: 10_000 })
    // The dialog stood open past the last free moment.
    t.clock.set('2027-01-02T16:01:00Z')
    const promised = { keptFils: 0, backFils: 10_000, aheadBackFils: 0 }
    await expect(v.guest.call(api.myCancel, { params: { token }, body: promised })).rejects.toMatchObject({
      code: 'cancel_changed',
    })
    expect(await v.mine(token)).toMatchObject({ status: 'booked', cancelKeptFils: 8_000 })
    const now = { keptFils: 8_000, backFils: 2_000, aheadBackFils: 0 }
    await v.guest.call(api.myCancel, { params: { token }, body: now })
    expect(await v.mine(token)).toMatchObject({ status: 'cancelled' })
  })

  it('undoes the no-show fee when the party is brought back, and takes it again if they still do not come', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    t.clock.set('2027-01-03T18:00:00Z')
    await act(v, 'no_show')
    expect((await v.books())[HELD]).toBeUndefined()
    await act(v, 'restore')
    // The fee is back on the deposit; what had already gone back to the card stays gone.
    const b = await v.books()
    expect(b[HELD]).toBe(-8_000)
    expect(b['VAT collected on sales']).toBeUndefined()
    expect(await v.mine(token)).toMatchObject({ status: 'booked', depositPaidFils: 8_000, canPay: true })
    await act(v, 'no_show')
    expect((await v.books())[HELD]).toBeUndefined()
    expect((await v.books())['VAT collected on sales']).toBe(-381)
  })
  it('gives everything left back when a party brought back is cancelled by the venue after all', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    t.clock.set('2027-01-03T18:00:00Z')
    await act(v, 'no_show')
    await act(v, 'restore')
    expect((await v.books())[HELD]).toBe(-8_000)
    await v.company.owner.call(api.setStatus, {
      params: { id: await v.id() },
      body: { action: 'cancel', waiveFee: true },
    })
    expect((await v.books())[HELD]).toBeUndefined()
    const back = await t.as(v.company, (ctx) =>
      ctx.tx.selectFrom('payments.refund').select('amountFils').where('method', '=', 'online').execute(),
    )
    expect(back.map((r) => r.amountFils).sort()).toEqual([2_000, 8_000])
  })
})
