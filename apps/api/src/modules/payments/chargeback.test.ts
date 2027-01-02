import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

/** A card company takes money back. The log keeps the evidence and the books follow what happens to the money. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>
let paymentId: string
const TODAY = '2027-01-01'
const id = () => crypto.randomUUID()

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
  // 45.00 by card, with the terminal's slip number.
  const bill = await counterOrder(cashier, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
  paymentId = id()
  await cashier.call(paymentsApi.startCard, {
    params: { id: bill.checkId },
    body: { paymentId, amountFils: 4_500 },
  })
  await cashier.call(paymentsApi.cardResult, {
    params: { id: paymentId },
    body: { result: 'approved', detail: 'SLIP-7781' },
  })
})

const record = (extra: Record<string, unknown> = {}) => {
  const chargebackId = id()
  return manager
    .call(paymentsApi.recordChargeback, {
      params: { id: chargebackId },
      body: {
        paymentId,
        amountFils: 4_500,
        feeFils: 500,
        receivedOn: TODAY,
        answerBy: '2027-01-08',
        reason: 'Guest says they never visited',
        moneyTaken: true,
        ...extra,
      },
    })
    .then(() => chargebackId)
}
const end = (chargebackId: string, result: 'won' | 'lost') =>
  manager.call(paymentsApi.closeChargeback, { params: { id: chargebackId }, body: { result } })
const ledger = async () => {
  await t.drainEvents()
  return books(company, TODAY)
}

describe('a chargeback', () => {
  it('collects the receipt, the order and the terminal slip', async () => {
    const chargebackId = await record()
    const detail = await manager.call(paymentsApi.chargeback, { params: { id: chargebackId } })
    expect(detail.chargeback).toMatchObject({ state: 'open', method: 'card', slip: 'SLIP-7781' })
    expect(detail.invoice?.totals.totalFils).toBe(4_500)
    expect(detail.order?.order.lines.map((l) => l.name)).toEqual(['Margherita'])
    expect(detail.order?.log.map((e) => e.action)).toContain('ordering.paid')
    expect(await manager.call(paymentsApi.chargebacks, {})).toMatchObject([{ id: chargebackId }])
  })

  it('holds the money as disputed, and it comes back when the case is won', async () => {
    const chargebackId = await record()
    let now = await ledger()
    expect(now['Money taken back by card companies, disputed']).toBe(4_500)
    expect(now['Card and payment fees']).toBe(500)
    expect(now.Bank).toBe(-5_000)

    await end(chargebackId, 'won')
    now = await ledger()
    expect(now['Money taken back by card companies, disputed']).toBeUndefined()
    // The fee is not given back.
    expect(now.Bank).toBe(-500)
    // The sale and its VAT stand.
    expect(now['Food sales']).toBe(-4_286)
  })

  it('is a loss when the case is lost', async () => {
    await end(await record(), 'lost')
    const now = await ledger()
    expect(now['Money lost to chargebacks']).toBe(4_500)
    expect(now['Money taken back by card companies, disputed']).toBeUndefined()
    expect(now.Bank).toBe(-5_000)
  })

  it('books nothing until the money is gone, and all of it if then lost', async () => {
    const chargebackId = await record({ moneyTaken: false })
    expect((await ledger()).Bank).toBeUndefined()
    await end(chargebackId, 'lost')
    const now = await ledger()
    expect(now.Bank).toBe(-5_000)
    expect(now['Money lost to chargebacks']).toBe(4_500)
  })

  it('cannot be for more than was paid, or twice for the same money', async () => {
    await expect(record({ amountFils: 4_501 })).rejects.toMatchObject({ code: 'too_much' })
    const first = await record()
    await expect(record()).rejects.toMatchObject({ code: 'too_much' })
    await expect(end(first, 'won')).resolves.toBeDefined()
    await expect(end(first, 'lost')).rejects.toMatchObject({ code: 'already_closed' })
  })

  it('keeps the disputed money from being refunded too', async () => {
    await record()
    const sales = await cashier.call(paymentsApi.sales, { query: {} })
    const preview = await manager.call(paymentsApi.refundPreview, {
      params: { id: sales.items[0]?.invoiceId as string },
      body: {},
    })
    expect(preview.totalFils).toBe(0)
  })

  it('is not for a cashier to record, nor for cash', async () => {
    await expect(
      cashier.call(paymentsApi.recordChargeback, {
        params: { id: id() },
        body: { paymentId, amountFils: 100, feeFils: 0, receivedOn: TODAY, reason: 'No', moneyTaken: true },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
    await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    const bill = await counterOrder(cashier, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    const cashId = id()
    await cashier.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: { paymentId: cashId, method: 'cash', amountFils: bill.totalFils },
    })
    await expect(record({ paymentId: cashId, amountFils: 100 })).rejects.toMatchObject({
      code: 'not_card_money',
    })
  })
})
