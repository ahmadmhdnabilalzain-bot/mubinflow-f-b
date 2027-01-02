import { guestsApi, ledgerApi, orderingApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

// A prepaid pass: paid for once, used a visit at a time at the till.

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>
const CARDS = 'Gift cards and passes not yet used'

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
const books = async () => {
  await t.drainEvents()
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-01' },
  })
  return Object.fromEntries(
    trialBalance.filter((a) => a.debitFils !== a.creditFils).map((a) => [a.name, a.debitFils - a.creditFils]),
  ) as Record<string, number>
}
const openShift = () => manager.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
/** Ten lattes for 150 dirhams: 15 each. */
const sellPass = (body: Record<string, unknown> = {}, who = manager) =>
  who.call(paymentsApi.sellValue, {
    body: {
      paymentId: id(),
      kind: 'pass',
      amountFils: 15_000,
      uses: 10,
      menuItemIds: [menu.items.latte],
      method: 'cash',
      ...body,
    } as never,
  })
const order = (items: ('latte' | 'margherita')[], qty = 1_000) =>
  counterOrder(
    cashier,
    items.map((item) => ({ menuItemId: menu.items[item], qty })),
  )
const usePass = (checkId: string, code: string, paymentId = id()) =>
  cashier.call(paymentsApi.usePass, { params: { id: checkId }, body: { paymentId, code } })
const view = (checkId: string) => cashier.call(paymentsApi.check, { params: { id: checkId } })
const usesLeft = async (code: string) =>
  (await company.owner.call(guestsApi.checkValue, { body: { code } })).balance

describe('a prepaid pass', () => {
  it('is sold only with a manager, into the drawer', async () => {
    await openShift()
    await expect(sellPass({}, cashier)).rejects.toMatchObject({ code: 'forbidden' })
    await sellPass()
    const b = await books()
    expect(b[CARDS]).toBe(-15_000)
    expect(b['Cash in the tills']).toBe(35_000)
  })

  it('pays for what it covers at what was paid for it, and counts a use', async () => {
    await openShift()
    const { code } = await sellPass()
    const bill = await order(['latte', 'margherita'])
    const paymentId = id()
    const result = await usePass(bill.checkId, code, paymentId)
    expect(result).toMatchObject({ uses: 1, paidFils: 1_500 })
    // The guest owes only for the rest: the latte is gone from the bill, at its full price.
    expect(result.openFils).toBe(4_500)
    expect(await usesLeft(code)).toBe(9)

    // Sent again: nothing more is used.
    expect(await usePass(bill.checkId, code, paymentId)).toMatchObject({ uses: 0 })
    expect(await usesLeft(code)).toBe(9)
    const b = await books()
    expect(b[CARDS]).toBe(-13_500)
  })

  it('covers as many units as the pass has left, and the invoice shows how it was paid', async () => {
    await openShift()
    const { code } = await sellPass({ uses: 2, amountFils: 3_000 })
    const bill = await order(['latte'], 3_000)
    const result = await usePass(bill.checkId, code)
    expect(result).toMatchObject({ uses: 2, paidFils: 3_000 })
    expect(result.openFils).toBeGreaterThan(0)
    await manager.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: { paymentId: id(), method: 'cash', amountFils: result.openFils },
    })
    const invoiceId = (await view(bill.checkId)).invoiceId as string
    const { invoice } = await company.owner.call(taxApi.getInvoice, { params: { id: invoiceId } })
    expect(invoice.payments.map((p) => p.method).sort()).toEqual(['cash', 'pass'])
    expect(await usesLeft(code)).toBe(0)
    const b = await books()
    expect(b[CARDS]).toBeUndefined()
    expect(b['Bills not yet matched to a payment']).toBeUndefined()
  })

  it('refuses a bill with nothing it covers, a bill already discounted, and an expired pass', async () => {
    await openShift()
    const { code } = await sellPass({ expiresOn: '2027-01-02' })
    const pizza = await order(['margherita'])
    await expect(usePass(pizza.checkId, code)).rejects.toMatchObject({ code: 'pass_item_missing' })

    const discounted = await order(['latte'])
    const line = discounted.order.lines[0]
    await manager.call(orderingApi.addDiscount, {
      params: { id: discounted.order.id },
      body: { lineId: line?.id, kind: 'percent', value: 5_000, reason: 'Friend' },
    })
    await expect(usePass(discounted.checkId, code)).rejects.toMatchObject({ code: 'pass_item_missing' })

    const late = await order(['latte'])
    t.clock.set('2027-01-03T08:00:00Z')
    await expect(usePass(late.checkId, code)).rejects.toMatchObject({ code: 'code_expired' })
    expect(await usesLeft(code)).toBe(0)
  })

  it('is not used while somebody else is paying the bill', async () => {
    await openShift()
    const { code } = await sellPass()
    const bill = await order(['latte', 'margherita'])
    await manager.call(paymentsApi.startCard, {
      params: { id: bill.checkId },
      body: { paymentId: id(), amountFils: bill.totalFils },
    })
    await expect(usePass(bill.checkId, code)).rejects.toMatchObject({ code: 'payment_in_progress' })
    expect(await usesLeft(code)).toBe(10)
    expect((await view(bill.checkId)).openFils).toBe(bill.totalFils)
    expect((await books())[CARDS]).toBe(-15_000)
  })

  it('has a price for every use, so what it covers can always be paid', async () => {
    await openShift()
    await expect(sellPass({ uses: 200, amountFils: 100 })).rejects.toMatchObject({ code: 'pass_price_low' })
    await expect(
      company.owner.call(guestsApi.issueValue, {
        body: { kind: 'pass', amount: 5, menuItemIds: [menu.items.latte] },
      }),
    ).rejects.toMatchObject({ code: 'sell_at_till' })
  })

  it('gets the use back when the bill is refunded', async () => {
    await openShift()
    const { code } = await sellPass()
    const bill = await order(['latte'])
    await usePass(bill.checkId, code)
    const invoiceId = (await view(bill.checkId)).invoiceId as string
    await manager.call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: { refundId: id(), reason: 'Spilt' },
    })
    expect(await usesLeft(code)).toBe(10)
    const b = await books()
    expect(b[CARDS]).toBe(-15_000)
  })

  it('is offered on the pay screen when the guest on the bill holds one', async () => {
    await openShift()
    const guest = await company.owner.call(guestsApi.create, { body: { name: 'Layla' } })
    await sellPass({ guestId: guest.id })
    const bill = await order(['latte'])
    await cashier.call(orderingApi.attachGuest, {
      params: { id: bill.order.id },
      body: { guestId: guest.id },
    })
    expect((await view(bill.checkId)).passes).toMatchObject([{ usesLeft: 10 }])
  })
})
