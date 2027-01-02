import { guestsApi, ledgerApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

// Selling gift cards and store credit: the money is taken at the till and owed in the books until it is used.

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>

const CARDS = 'Gift cards not yet used'
const CREDIT = 'Guest credit not yet used'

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
  manager = await t.person(company, 'manager', { pin: '246810' })
})

const id = () => crypto.randomUUID()
const openShift = () => cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
const sell = (body: Record<string, unknown> = {}, who = cashier) =>
  who.call(paymentsApi.sellValue, {
    body: { paymentId: id(), kind: 'gift_card', amountFils: 10_000, method: 'cash', ...body } as never,
  })
const closeBooks = async (day = '2027-01-01') => {
  await t.drainEvents()
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: day },
  })
  return Object.fromEntries(
    trialBalance.filter((a) => a.debitFils !== a.creditFils).map((a) => [a.name, a.debitFils - a.creditFils]),
  ) as Record<string, number>
}
/** What every card, pass and credit together still owes, by kind. */
const owed = () =>
  t.as(company, async (ctx) => {
    const rows = await ctx.tx
      .selectFrom('guests.valueEntry as e')
      .innerJoin('guests.valueAccount as a', 'a.id', 'e.accountId')
      .select(['a.kind', 'e.valueFils'])
      .execute()
    const sum = (kinds: string[]) =>
      rows.filter((r) => kinds.includes(r.kind)).reduce((s, r) => s + r.valueFils, 0)
    return { cards: sum(['gift_card', 'pass']), credit: sum(['store_credit']) }
  })
/** The sum of all cards is what the accounts say is owed. */
const tied = async (day = '2027-01-01') => {
  const b = await closeBooks(day)
  const stored = await owed()
  // A debt is a credit balance, so it is negative in the trial balance.
  expect({ cards: 0 - (b[CARDS] ?? 0), credit: 0 - (b[CREDIT] ?? 0) }).toEqual(stored)
  return b
}
const order = () => counterOrder(cashier, [{ menuItemId: menu.items.margherita, qty: 1_000 }])

describe('selling a gift card', () => {
  it('needs an open shift for cash, takes the money into the drawer and owes it', async () => {
    await expect(sell()).rejects.toMatchObject({ code: 'no_shift' })
    const shift = await openShift()
    const sold = await sell()
    expect(sold.code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/)
    expect((await cashier.call(paymentsApi.giftCard, { body: { code: sold.code } })).balanceFils).toBe(10_000)

    const b = await tied()
    expect(b['Cash in the tills']).toBe(30_000)
    expect(b[CARDS]).toBe(-10_000)

    const count = await cashier.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 10_000, count: 3 }] },
    })
    expect(count.differenceFils).toBe(0)
  })

  it('sent again takes nothing and shows the same code', async () => {
    await openShift()
    const paymentId = id()
    const first = await sell({ paymentId })
    const again = await sell({ paymentId })
    expect(again).toEqual(first)
    const b = await tied()
    expect(b['Cash in the tills']).toBe(30_000)
    await expect(sell({ paymentId, amountFils: 5_000 })).rejects.toMatchObject({ code: 'payment_reused' })
  })

  it('shows the code again only to whoever sold it, just after', async () => {
    await openShift()
    const paymentId = id()
    await sell({ paymentId })
    await expect(sell({ paymentId }, manager)).rejects.toMatchObject({ code: 'payment_reused' })
    t.clock.advance({ minutes: 11 })
    await expect(sell({ paymentId })).rejects.toMatchObject({ code: 'payment_reused' })
  })

  it('by card books money on the way to the bank', async () => {
    await sell({ method: 'card' })
    const b = await tied()
    expect(b['Card payments on the way to the bank']).toBe(10_000)
    expect(b[CARDS]).toBe(-10_000)
  })

  it('cannot be done from the back office with money changing hands', async () => {
    await expect(
      company.owner.call(guestsApi.issueValue, {
        body: { kind: 'gift_card', amount: 10_000, paidFils: 10_000 },
      }),
    ).rejects.toMatchObject({ code: 'sell_at_till' })
  })

  it('unused can be given back, the way it was paid, once', async () => {
    await openShift()
    const sold = await sell()
    const refund = { refundId: id(), reason: 'Bought by mistake' }
    await manager.call(paymentsApi.openShift, { body: { drawer: 'Till 2', floatFils: 20_000 } })
    const back = () => manager.call(paymentsApi.refundValue, { params: { id: sold.paymentId }, body: refund })
    await back()
    await back()
    await expect(
      manager.call(paymentsApi.refundValue, {
        params: { id: sold.paymentId },
        body: { refundId: id(), reason: 'Again' },
      }),
    ).rejects.toMatchObject({ code: 'nothing_left' })
    expect((await cashier.call(paymentsApi.giftCard, { body: { code: sold.code } })).balanceFils).toBe(0)
    const b = await tied()
    expect(b[CARDS]).toBeUndefined()
  })
})

describe('the sum of all cards', () => {
  it('stays what the books owe through giving, spending, refunding and expiry', async () => {
    await openShift()
    const guest = await company.owner.call(guestsApi.create, { body: { name: 'Layla' } })
    const card = await sell({ amountFils: 20_000, expiresOn: '2027-01-10' })
    await sell({ kind: 'store_credit', amountFils: 5_000, guestId: guest.id })
    // Given away, so no money: it is a cost.
    await company.owner.call(guestsApi.issueValue, {
      body: { kind: 'store_credit', amount: 3_000, guestId: guest.id, reason: 'Cold soup' },
    })
    await company.owner.call(guestsApi.issueValue, { body: { kind: 'gift_card', amount: 1_000 } })
    const bill = await order()
    const paid = await cashier.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: { paymentId: id(), method: 'gift_card', amountFils: bill.totalFils, code: card.code },
    })
    let b = await tied()
    expect(b['Credit and gift cards given away']).toBe(4_000)

    await manager.call(paymentsApi.refund, {
      params: { id: paid.invoiceId as string },
      body: { refundId: id(), reason: 'Wrong dish' },
    })
    await tied()

    t.clock.set('2027-01-11T08:00:00Z')
    await t.app.worker.runDueSchedules()
    b = await tied('2027-01-11')
    expect(b['Other income']).toBe(-20_000)
  })

  it('still writes off a card that had money put back after it ran out', async () => {
    await openShift()
    const card = await sell({ amountFils: 20_000, expiresOn: '2027-01-02' })
    const bill = await order()
    const paid = await cashier.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: { paymentId: id(), method: 'gift_card', amountFils: bill.totalFils, code: card.code },
    })
    t.clock.set('2027-01-03T08:00:00Z')
    await t.app.worker.runDueSchedules()
    await manager.call(paymentsApi.refund, {
      params: { id: paid.invoiceId as string },
      body: { refundId: id(), reason: 'Wrong dish' },
    })
    // The money came back: the card is good again for a year, so it is still owed the next day.
    t.clock.set('2027-01-04T08:00:00Z')
    await t.app.worker.runDueSchedules()
    await tied('2027-01-04')
    expect(await owed()).toEqual({ cards: bill.totalFils, credit: 0 })
    // And written off when that year is over.
    t.clock.set('2028-01-05T08:00:00Z')
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect(await owed()).toEqual({ cards: 0, credit: 0 })
  })
})
