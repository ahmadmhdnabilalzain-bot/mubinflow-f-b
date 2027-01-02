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
import { counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

// The two questions the tax rules leave open: when a booking deposit is invoiced, and VAT on a staff meal.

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
  await company.owner.call(taxApi.saveChoices, {
    body: { staffMealVat: 'unasked', depositInvoice: 'at_receipt' },
  })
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
const VAT = 'VAT collected on sales'
type Venue = Awaited<ReturnType<typeof venue>>

const vatDue = async (v: Venue) =>
  (
    await v.company.owner.call(taxApi.vatReturn, { query: { from: '2027-01-01', to: '2027-03-31' } })
  ).boxes.find((b) => b.box === '14')?.vatFils

describe('a booking deposit invoiced on receipt', () => {
  it('has a tax invoice at once, which is taken back when the money pays the bill, so nothing is taxed twice', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    const [advance] = await v.invoices()
    expect(advance).toMatchObject({ totalFils: 10_000, vatFils: 476 })
    let b = await v.books()
    expect(b[VAT]).toBe(-476)
    expect(b[HELD]).toBeUndefined()
    expect(await vatDue(v)).toBe(476)
    // It can be given back only with the money.
    await expect(
      v.company.owner.call(taxApi.createCreditNote, {
        body: { invoiceId: advance?.id as string, reason: 'Wrong' },
      }),
    ).rejects.toMatchObject({ code: 'advance_invoice' })

    const reservationId = await v.id()
    t.clock.set('2027-01-03T16:00:00Z')
    await v.company.owner.call(api.setStatus, { params: { id: reservationId }, body: { action: 'seat' } })
    await t.drainEvents()
    const order = (await v.company.owner.call(orderingApi.board)).orders[0]
    const full = await v.company.owner.call(orderingApi.addLines, {
      params: { id: order?.id as string },
      body: { lines: [{ menuItemId: v.menu.items.steak, qty: 500_000 }], send: true },
    })
    const checkId = full.checks[0]?.id as string
    const view = await v.company.owner.call(paymentsApi.check, { params: { id: checkId } })
    await v.company.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'deposit',
        depositId: view.deposits[0]?.id as string,
        amountFils: 10_000,
      },
    })
    await v.company.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'bank_transfer',
        amountFils: view.freeFils - 10_000,
        detail: 'Omar',
      },
    })
    b = await v.books()
    // Only the VAT of the meal is left, and no deposit is owed.
    const meal = (await v.invoices()).find((i) => i.totalFils === view.freeFils)
    expect(b[VAT]).toBe(-(meal?.vatFils ?? 0))
    expect(b[HELD]).toBeUndefined()
    expect(await vatDue(v)).toBe(meal?.vatFils)
  })

  it('leaves only the fee taxed when the party does not come and the rest goes back', async () => {
    const v = await venue()
    const { token } = await v.book()
    await v.pay(token)
    t.clock.set('2027-01-03T18:00:00Z')
    await v.company.owner.call(api.setStatus, { params: { id: await v.id() }, body: { action: 'no_show' } })
    await t.drainEvents()
    const b = await v.books()
    expect(b[VAT]).toBe(-381)
    expect(b[HELD]).toBeUndefined()
    expect(b['Online payments on the way to the bank']).toBe(8_000)
    expect(await vatDue(v)).toBe(381)
  })
})

describe('a staff meal', () => {
  const eat = async (choice: 'unasked' | 'none') => {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    await giveTrn(company)
    await company.owner.call(taxApi.saveChoices, {
      body: { staffMealVat: choice, depositInvoice: 'unasked' },
    })
    const { checkId, totalFils } = await counterOrder(company.owner, [
      { menuItemId: menu.items.steak, qty: 500_000 },
    ])
    await company.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'staff_meal',
        amountFils: totalFils,
        detail: 'Rami',
      },
    })
    await t.drainEvents()
    const [invoice] = (await company.owner.call(taxApi.listInvoices, { query: {} })).items
    return { invoice, totalFils }
  }

  it('carries VAT until the business says otherwise, and then none, for the same money', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const asBefore = await eat('unasked')
    expect(asBefore.invoice?.vatFils).toBeGreaterThan(0)
    const none = await eat('none')
    expect(none.invoice).toMatchObject({ totalFils: none.totalFils, vatFils: 0 })
  })
})
