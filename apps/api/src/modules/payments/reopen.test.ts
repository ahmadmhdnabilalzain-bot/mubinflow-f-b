import {
  guestsApi,
  identityApi,
  insightsApi,
  ledgerApi,
  orderingApi,
  paymentsApi,
  taxApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { loyaltyFor } from '../guests/index.ts'

/**
 * A closed bill is opened again: the invoice is credited and a new one made, the money stays on the bill. The measure
 * of "right": everything ends as if the bill had been correct the first time.
 */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(() => t.clock.set('2027-01-01T08:00:00Z'))

const TODAY = '2027-01-01'
const id = () => crypto.randomUUID()
type Dish = 'margherita' | 'latte'

/** A restaurant with a cashier on an open drawer. */
async function venue() {
  const company = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  const cashier = await t.person(company, 'cashier', { name: 'Asha' })
  const manager = await t.person(company, 'manager', { pin: '246810' })
  const shift = await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
  return { company, menu, cashier, manager, shift }
}
type Venue = Awaited<ReturnType<typeof venue>>

const order = (v: Venue, dishes: Dish[]) =>
  counterOrder(
    v.cashier,
    dishes.map((d) => ({ menuItemId: v.menu.items[d as keyof SeededMenu['items']], qty: 1_000 })),
  )
const view = (v: Venue, checkId: string) => v.cashier.call(paymentsApi.check, { params: { id: checkId } })
const payCash = (v: Venue, checkId: string, amountFils: number, tipFils = 0) =>
  v.cashier.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method: 'cash', amountFils, tipFils },
  })
async function payCard(v: Venue, checkId: string, amountFils: number, tipFils = 0) {
  const paymentId = id()
  await v.cashier.call(paymentsApi.startCard, {
    params: { id: checkId },
    body: { paymentId, amountFils, tipFils },
  })
  return v.cashier.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'approved' } })
}
const reopen = (v: Venue, invoiceId: string, reason = 'A drink was forgotten') =>
  v.manager.call(paymentsApi.reopen, { params: { id: invoiceId }, body: { reason } })
const addLatte = (v: Venue, orderId: string) =>
  v.cashier.call(orderingApi.addLines, {
    params: { id: orderId },
    body: { lines: [{ menuItemId: v.menu.items.latte, qty: 1_000 }], send: true },
  })
async function cancel(v: Venue, orderId: string, dish: Dish) {
  const full = await v.manager.call(orderingApi.order, { params: { id: orderId } })
  const line = full.lines.find((l) => l.menuItemId === v.menu.items[dish as keyof SeededMenu['items']])
  await v.manager.call(orderingApi.cancelLine, {
    params: { id: line?.id ?? '' },
    body: { reason: 'Never ordered', made: false },
  })
}
const closeBooks = async (v: Venue) => {
  await t.drainEvents()
  return books(v.company, TODAY)
}
async function drawer(v: Venue) {
  const report = await v.manager.call(paymentsApi.shiftReport, { params: { id: v.shift.id } })
  return { cash: report.cash.expectedFils, tips: report.tips.reduce((s, x) => s + x.tipFils, 0) }
}
async function sales(v: Venue) {
  await t.drainEvents()
  const of = async (report: 'days' | 'methods' | 'items') =>
    (
      await v.company.owner.call(insightsApi.report, {
        params: { report },
        query: { from: TODAY, to: TODAY },
      })
    ).rows.map(({ key: _key, ...row }) => row)
  return { days: await of('days'), methods: await of('methods'), items: await of('items') }
}
const staffSales = (v: Venue) =>
  t.as(v.company, async (ctx) => {
    const rows = await ctx.tx.selectFrom('people.sale').selectAll().execute()
    const sum = (k: 'netFils' | 'tipFils') => rows.reduce((s, r) => s + Number(r[k]), 0)
    return { net: sum('netFils'), tips: sum('tipFils') }
  })

/** Everything that must come out the same. */
const outcome = async (v: Venue) => ({
  books: await closeBooks(v),
  drawer: await drawer(v),
  sales: await sales(v),
  staff: await staffSales(v),
})

describe('re-opening a closed bill', () => {
  it('adds a forgotten drink and ends as if it had been on the bill', async () => {
    const v = await venue()
    const bill = await order(v, ['margherita'])
    const first = await payCash(v, bill.checkId, bill.totalFils, 300)
    const opened = await reopen(v, first.invoiceId as string)
    expect(opened).toEqual({ checkId: bill.checkId, orderId: bill.order.id })
    expect(await view(v, bill.checkId)).toMatchObject({
      status: 'open',
      reopened: true,
      openFils: 0,
      payments: [{ amountFils: bill.totalFils, tipFils: 300 }],
    })

    await addLatte(v, bill.order.id)
    const more = (await view(v, bill.checkId)).openFils
    expect(more).toBe(2_000)
    const second = await payCash(v, bill.checkId, more)
    expect(second.invoiceId).not.toBeNull()

    const straight = await venue()
    const right = await order(straight, ['margherita', 'latte'])
    // Two lots of cash there too, so that the count of payments agrees.
    await payCash(straight, right.checkId, bill.totalFils, 300)
    await payCash(straight, right.checkId, more)
    expect(await outcome(v)).toEqual(await outcome(straight))

    // The old invoice is credited, never changed, and only the new one is offered for refunds.
    const latest = await v.company.owner.call(taxApi.getInvoice, {
      params: { id: second.invoiceId as string },
    })
    expect(latest.invoice.replacesInvoiceId).toBe(first.invoiceId)
    const old = await v.company.owner.call(taxApi.getInvoice, { params: { id: first.invoiceId as string } })
    expect(old.invoice.totals.totalFils).toBe(bill.totalFils)
    const paid = await v.cashier.call(paymentsApi.sales, { query: {} })
    expect(paid.items.map((i) => i.invoiceId)).toEqual([second.invoiceId])
  })

  it('takes a wrong drink off and gives the money back the way it came', async () => {
    const v = await venue()
    const bill = await order(v, ['margherita', 'latte'])
    const first = await payCard(v, bill.checkId, bill.totalFils, 500)
    await reopen(v, first.invoiceId as string, 'The latte was never ordered')
    await cancel(v, bill.order.id, 'latte')
    expect((await view(v, bill.checkId)).openFils).toBe(-2_000)

    const give = { refundId: id(), cardDone: false }
    const back = () =>
      v.manager.call(paymentsApi.giveBackExcess, { params: { id: bill.checkId }, body: give })
    await expect(back()).rejects.toMatchObject({ code: 'give_back_on_terminal' })
    give.cardDone = true
    const given = await back()
    expect(given).toMatchObject({ totalFils: 2_000 })
    expect(given.invoiceId).not.toBeNull()
    // Sent again, nothing more goes back.
    await expect(back()).resolves.toMatchObject({ totalFils: 2_000, invoiceId: given.invoiceId })

    const straight = await venue()
    const right = await order(straight, ['margherita'])
    await payCard(straight, right.checkId, right.totalFils, 500)
    const [a, b] = [await outcome(v), await outcome(straight)]
    expect(a.books).toEqual(b.books)
    expect(a.drawer).toEqual(b.drawer)
    expect(a.staff).toEqual(b.staff)
    expect(a.sales.days).toEqual(b.sales.days)
  })

  it('can be closed again with nothing changed', async () => {
    const v = await venue()
    const bill = await order(v, ['latte'])
    const first = await payCash(v, bill.checkId, bill.totalFils)
    await reopen(v, first.invoiceId as string, 'Opened by mistake')
    const again = await v.cashier.call(paymentsApi.settleReopened, { params: { id: bill.checkId } })
    expect(again.invoiceId).not.toBeNull()
    const straight = await venue()
    const right = await order(straight, ['latte'])
    await payCash(straight, right.checkId, right.totalFils)
    expect(await outcome(v)).toEqual(await outcome(straight))
  })

  it('needs the right and a reason, and refuses what has already been given back', async () => {
    const v = await venue()
    const bill = await order(v, ['latte'])
    const paid = await payCash(v, bill.checkId, bill.totalFils)
    const call = (who: Venue['cashier'], reason: string, token?: string) =>
      who.call(paymentsApi.reopen, {
        params: { id: paid.invoiceId as string },
        body: { reason },
        ...(token ? { approval: token } : {}),
      })
    await expect(call(v.cashier, 'Please')).rejects.toMatchObject({ code: 'forbidden' })
    await expect(call(v.manager, '')).rejects.toMatchObject({ code: 'invalid_input' })
    // A manager's PIN at the cashier's till is enough.
    const { approvalToken } = await v.cashier.call(identityApi.approve, {
      body: { pin: '246810', permission: 'payments.reopen', branchId: v.company.branchId } as never,
    })
    await expect(call(v.cashier, 'Wrong table', approvalToken)).resolves.toMatchObject({
      checkId: bill.checkId,
    })
    await expect(call(v.manager, 'Again')).rejects.toMatchObject({ code: 'already_credited' })
  })

  it('does not issue the new invoice while money is still owed either way', async () => {
    const v = await venue()
    const bill = await order(v, ['latte'])
    const paid = await payCash(v, bill.checkId, bill.totalFils)
    await reopen(v, paid.invoiceId as string)
    await addLatte(v, bill.order.id)
    await expect(
      v.cashier.call(paymentsApi.settleReopened, { params: { id: bill.checkId } }),
    ).rejects.toMatchObject({ code: 'not_settled' })
    await expect(
      v.manager.call(paymentsApi.giveBackExcess, {
        params: { id: bill.checkId },
        body: { refundId: id(), cardDone: false },
      }),
    ).rejects.toMatchObject({ code: 'nothing_left' })
    // The order cannot be thrown away with money on it.
    await expect(
      v.manager.call(orderingApi.cancelOrder, { params: { id: bill.order.id }, body: { reason: 'x' } }),
    ).rejects.toMatchObject({ code: 'already_paid' })
  })

  it('opens one part of a split bill and leaves the other alone', async () => {
    const v = await venue()
    const bill = await order(v, ['margherita', 'latte'])
    const split = await v.cashier.call(orderingApi.split, {
      params: { id: bill.order.id },
      body: { by: 'even', ways: 2 },
    })
    const checks = split.checks.filter((c) => c.totals.totalFils > 0)
    const paid = []
    for (const check of checks) paid.push(await payCash(v, check.id, check.totals.totalFils))
    const [one, two] = checks
    await reopen(v, paid[0]?.invoiceId as string)
    expect(await view(v, one?.id as string)).toMatchObject({ openFils: 0, totalFils: one?.totals.totalFils })
    expect(await view(v, two?.id as string)).toMatchObject({ status: 'paid' })
    await addLatte(v, bill.order.id)
    await payCash(v, one?.id as string, 2_000)
    expect((await closeBooks(v))['Bills not yet matched to a payment']).toBeUndefined()
  })
})

describe('re-opening and what builds on a sale', () => {
  it('takes the stock of what was added, and gives back the stock of what was never made', async () => {
    const v = await venue()
    const bill = await order(v, ['margherita'])
    const first = await payCash(v, bill.checkId, bill.totalFils)
    await reopen(v, first.invoiceId as string)
    await addLatte(v, bill.order.id)
    await cancel(v, bill.order.id, 'margherita')
    await t.drainEvents()
    const left = await view(v, bill.checkId)
    expect(left).toMatchObject({ openFils: -2_500, lines: [{ name: 'Latte' }] })
    // Money back out of the cashier's drawer, with a manager's PIN, and the new invoice says what was kept.
    const { approvalToken } = await v.cashier.call(identityApi.approve, {
      body: { pin: '246810', permission: 'payments.refund', branchId: v.company.branchId } as never,
    })
    const back = await v.cashier.call(paymentsApi.giveBackExcess, {
      params: { id: bill.checkId },
      body: { refundId: id(), cardDone: false },
      approval: approvalToken,
    })
    expect(back).toMatchObject({ totalFils: 2_500, cashFils: 2_500 })
    const latest = await v.company.owner.call(taxApi.getInvoice, { params: { id: back.invoiceId as string } })
    expect(latest.invoice.payments).toMatchObject([{ amountFils: 2_000 }])
    expect((await drawer(v)).cash).toBe(22_000)
    const ledger = await closeBooks(v)
    expect(ledger['Bills not yet matched to a payment']).toBeUndefined()
    expect(ledger['Cash in the tills']).toBe(22_000)
  })

  it('counts loyalty points and the visit for the corrected bill only', async () => {
    const v = await venue()
    const { owner } = v.company
    await owner.call(guestsApi.saveLoyaltySettings, {
      body: { pointsPerAed: 1, pointValueFils: 5, expiryMonths: 12, birthdayPoints: 0, tiers: [] },
    })
    const guest = await owner.call(guestsApi.create, { body: { name: 'Omar', phones: ['0504440001'] } })
    const bill = await order(v, ['margherita'])
    await owner.call(orderingApi.attachGuest, { params: { id: bill.order.id }, body: { guestId: guest.id } })
    const first = await payCash(v, bill.checkId, bill.totalFils)
    await t.drainEvents()
    await reopen(v, first.invoiceId as string)
    await addLatte(v, bill.order.id)
    await payCash(v, bill.checkId, 2_000)
    await t.drainEvents()
    const state = await t.as(v.company, (ctx) => loyaltyFor(ctx, guest.id))
    expect(state.points).toBe(65)
    const profile = await owner.call(guestsApi.get, { params: { id: guest.id } })
    expect(profile.habits).toMatchObject({ visits: 1, totalFils: 6_500 })
  })
})

describe('re-opening, and money taken and partly given back afterwards', () => {
  it('counts it once in the books and in the reports', async () => {
    const v = await venue()
    const bill = await order(v, ['latte'])
    const first = await payCard(v, bill.checkId, bill.totalFils)
    await reopen(v, first.invoiceId as string)
    await addLatte(v, bill.order.id)
    // A second latte that is paid for, and then turns out not to have been made.
    await addLatte(v, bill.order.id)
    await payCard(v, bill.checkId, 3_000)
    const full = await v.manager.call(orderingApi.order, { params: { id: bill.order.id } })
    await v.manager.call(orderingApi.cancelLine, {
      params: { id: full.lines.at(-1)?.id ?? '' },
      body: { reason: 'Never made', made: false },
    })
    expect((await view(v, bill.checkId)).openFils).toBe(-1_000)
    await v.manager.call(paymentsApi.giveBackExcess, {
      params: { id: bill.checkId },
      body: { refundId: id(), cardDone: true },
    })
    const ledger = await closeBooks(v)
    expect(ledger['Card payments on the way to the bank']).toBe(4_000)
    expect(ledger['Bills not yet matched to a payment']).toBeUndefined()
    const { methods } = await sales(v)
    // 2,000 and 3,000 taken, 1,000 given back.
    expect(methods[0]?.values).toContain(4_000)
  })
})

describe('re-opening a bill paid from something else', () => {
  it('leaves an account owing exactly what the corrected bill came to', async () => {
    const v = await venue()
    const accountId = id()
    await v.company.owner.call(ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Creek Offices', limitFils: 500_000, termsDays: 30 },
    })
    const owed = async () => {
      await t.drainEvents()
      const all = await v.company.owner.call(ledgerApi.houseAccounts, {})
      return all.find((a) => a.id === accountId)?.owedFils
    }
    const bill = await order(v, ['margherita', 'latte'])
    const first = await v.manager.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: {
        paymentId: id(),
        method: 'house_account',
        amountFils: bill.totalFils,
        accountId,
        detail: 'Noura',
      },
    })
    expect(await owed()).toBe(6_500)
    await reopen(v, first.invoiceId as string)
    await cancel(v, bill.order.id, 'latte')
    await v.manager.call(paymentsApi.giveBackExcess, {
      params: { id: bill.checkId },
      body: { refundId: id(), cardDone: false },
    })
    expect(await owed()).toBe(4_500)
    expect((await closeBooks(v))['Bills not yet matched to a payment']).toBeUndefined()
  })

  it('puts back on a deposit what the corrected bill no longer needs', async () => {
    const v = await venue()
    const depositId = id()
    await v.cashier.call(paymentsApi.takeDeposit, {
      body: { paymentId: depositId, method: 'cash', amountFils: 10_000, detail: 'Omar, Friday' },
    })
    const left = async () => (await v.cashier.call(paymentsApi.deposits, {}))[0]?.leftFils
    const bill = await order(v, ['margherita', 'latte'])
    const first = await v.cashier.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: { paymentId: id(), method: 'deposit', depositId, amountFils: bill.totalFils },
    })
    expect(await left()).toBe(3_500)
    await reopen(v, first.invoiceId as string)
    await cancel(v, bill.order.id, 'latte')
    await v.manager.call(paymentsApi.giveBackExcess, {
      params: { id: bill.checkId },
      body: { refundId: id(), cardDone: false },
    })
    expect(await left()).toBe(5_500)
    expect((await closeBooks(v))['Bills not yet matched to a payment']).toBeUndefined()
  })
})

describe('a partial refund of a bill paid from a deposit', () => {
  it('goes back onto the deposit', async () => {
    const v = await venue()
    const depositId = id()
    await v.cashier.call(paymentsApi.takeDeposit, {
      body: { paymentId: depositId, method: 'cash', amountFils: 10_000, detail: 'Omar, Friday' },
    })
    const bill = await order(v, ['margherita', 'latte'])
    const paid = await v.cashier.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: { paymentId: id(), method: 'deposit', depositId, amountFils: bill.totalFils },
    })
    const latte = bill.order.lines.find((l) => l.menuItemId === v.menu.items.latte)
    await v.manager.call(paymentsApi.refund, {
      params: { id: paid.invoiceId as string },
      body: { refundId: id(), lines: [{ lineId: latte?.id ?? '' }], reason: 'Not served' },
    })
    expect((await v.cashier.call(paymentsApi.deposits, {}))[0]?.leftFils).toBe(5_500)
  })
})
