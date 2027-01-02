import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn, useTestGateway } from '../../../test/payments-fixture.ts'
import { json } from '../../platform/db.ts'
import { startOnlinePayment } from './index.ts'

/** A company bill over AED 10,000 needs the buyer's address before any money moves. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
const id = () => crypto.randomUUID()
const NO_ADDRESS = { name: 'Gulf Events LLC', trn: '100000000000003' }
const WITH_ADDRESS = { ...NO_ADDRESS, address: 'Office 12, Al Quoz 3, Dubai', emirate: 'DXB' }
const REFUSED = { code: 'buyer_address_needed' }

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
  await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
})

const order = (portions: number) =>
  counterOrder(cashier, [{ menuItemId: menu.items.margherita, qty: portions * 1_000 }])
const setBuyer = (checkId: string, buyer: typeof NO_ADDRESS | typeof WITH_ADDRESS) =>
  cashier.call(orderingApi.setBuyer, { params: { id: checkId }, body: { buyer } })
const view = (checkId: string) => cashier.call(paymentsApi.check, { params: { id: checkId } })
const count = (table: 'payments.payment' | 'payments.attempt' | 'tax.invoice') =>
  t.as(company, async (ctx) => (await ctx.tx.selectFrom(table).select('id').execute()).length)

/** The company went on a small bill, which then grew past the limit. */
async function grownCompanyBill() {
  const small = await order(1)
  await setBuyer(small.checkId, NO_ADDRESS)
  await cashier.call(orderingApi.addLines, {
    params: { id: small.order.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 250_000 }], send: true },
  })
  const seen = await view(small.checkId)
  expect(seen.totalFils).toBeGreaterThan(1_000_000)
  return { checkId: small.checkId, totalFils: seen.totalFils }
}

describe('a company bill over AED 10,000', () => {
  it('takes the company only with its address', async () => {
    const big = await order(250)
    await expect(setBuyer(big.checkId, NO_ADDRESS)).rejects.toMatchObject(REFUSED)
    await setBuyer(big.checkId, WITH_ADDRESS)
    expect(await view(big.checkId)).toMatchObject({ buyerAddressMissing: false, buyer: WITH_ADDRESS })
  })

  it('tells the till, and takes no cash and holds no card without the address', async () => {
    const bill = await grownCompanyBill()
    expect(await view(bill.checkId)).toMatchObject({ buyerAddressMissing: true, buyer: NO_ADDRESS })
    for (const amountFils of [bill.totalFils, 100_000]) {
      await expect(
        cashier.call(paymentsApi.pay, {
          params: { id: bill.checkId },
          body: { paymentId: id(), method: 'cash', amountFils },
        }),
      ).rejects.toMatchObject(REFUSED)
      await expect(
        cashier.call(paymentsApi.startCard, {
          params: { id: bill.checkId },
          body: { paymentId: id(), amountFils },
        }),
      ).rejects.toMatchObject(REFUSED)
    }
    expect(await count('payments.payment')).toBe(0)
    expect(await count('payments.attempt')).toBe(0)
  })

  it('opens no online payment page either', async () => {
    await useTestGateway(company)
    const bill = await grownCompanyBill()
    await expect(
      t.as(company, (ctx) =>
        startOnlinePayment(ctx, {
          purpose: 'check',
          checkId: bill.checkId,
          amountFils: bill.totalFils,
          tipFils: 0,
          returnPath: '/t/x',
          language: 'en',
        }),
      ),
    ).rejects.toMatchObject(REFUSED)
    expect(await count('payments.attempt')).toBe(0)
  })

  it('sends a full invoice once the address is there', async () => {
    const bill = await grownCompanyBill()
    await setBuyer(bill.checkId, WITH_ADDRESS)
    const paid = await cashier.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: { paymentId: id(), method: 'cash', amountFils: bill.totalFils },
    })
    const receipt = await cashier.call(paymentsApi.receipt, { params: { id: paid.invoiceId as string } })
    expect(receipt).toMatchObject({ kind: 'full', buyer: WITH_ADDRESS })
  })

  it('says why money already taken is on no bill, and puts it there once the address is added', async () => {
    const big = await order(250)
    await setBuyer(big.checkId, WITH_ADDRESS)
    const paymentId = id()
    await cashier.call(paymentsApi.startCard, {
      params: { id: big.checkId },
      body: { paymentId, amountFils: big.totalFils },
    })
    // As an older version left it: the company on the bill, no address.
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('ordering.guestCheck')
        .set({ buyer: json(NO_ADDRESS) })
        .where('id', '=', big.checkId)
        .execute(),
    )
    await cashier.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'approved' } })
    const manager = await t.person(company, 'manager')
    const doubts = () => manager.call(paymentsApi.doubts, {})
    expect(await doubts()).toMatchObject([
      { received: true, problem: 'buyer_address_needed', buyerAddressMissing: true, buyer: NO_ADDRESS },
    ])
    const apply = () =>
      manager.call(paymentsApi.resolve, { params: { id: paymentId }, body: { decision: 'apply' } })
    await expect(apply()).rejects.toMatchObject(REFUSED)

    await setBuyer(big.checkId, WITH_ADDRESS)
    expect(await doubts()).toMatchObject([{ buyerAddressMissing: false }])
    expect(await apply()).toMatchObject({ state: 'paid' })
    expect(await count('tax.invoice')).toBe(1)
    expect(await count('payments.payment')).toBe(1)
  })
})
