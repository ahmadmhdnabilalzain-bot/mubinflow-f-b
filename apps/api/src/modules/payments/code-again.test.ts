import { guestsApi, identityApi, type Permission, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { giveTrn } from '../../../test/payments-fixture.ts'

// A buyer lost the code of a card: it is found by their phone, and shown again only with a manager.

let t: TestApp
let company: TestCompany
let cashier: Awaited<ReturnType<TestApp['person']>>

const id = () => crypto.randomUUID()
const PHONE = '0501234567'

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  await giveTrn(company)
  cashier = await t.person(company, 'cashier')
  await t.person(company, 'manager', { name: 'Omar', pin: '4321' })
  await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
})

const sell = (more: { buyerPhone?: string; guestId?: string } = {}) =>
  cashier.call(paymentsApi.sellValue, {
    body: { paymentId: id(), kind: 'gift_card', amountFils: 10_000, method: 'cash', ...more },
  })
const find = (phone: string) => cashier.call(paymentsApi.findValueSales, { body: { phone } })
const approval = async (permission: Permission) =>
  (await cashier.call(identityApi.approve, { body: { pin: '4321', permission, branchId: company.branchId } }))
    .approvalToken
const show = (paymentId: string, phone: string, token?: string) =>
  cashier.call(paymentsApi.showCode, {
    params: { id: paymentId },
    body: { phone },
    ...(token ? { approval: token } : {}),
  })

describe('a code that was lost', () => {
  it('is found by the phone given at the sale, and shown again with a manager', async () => {
    const sold = await sell({ buyerPhone: PHONE })
    await sell({ buyerPhone: '0509999999' })
    // The next day, long past the ten minutes the seller has.
    t.clock.set('2027-01-02T08:00:00Z')
    const found = await find('+971 50 123 4567')
    expect(found).toMatchObject([{ paymentId: sold.paymentId, leftFils: 10_000, kind: 'gift_card' }])
    // The list shows the end of the code only.
    expect(JSON.stringify(found)).not.toContain(sold.code)

    await expect(show(sold.paymentId, PHONE)).rejects.toMatchObject({ status: 403 })
    const token = await approval('payments.find_code')
    expect(await show(sold.paymentId, PHONE, token)).toEqual({ code: sold.code })

    const log = await t.as(company, async (ctx) =>
      JSON.stringify(await ctx.tx.selectFrom('platform.audit').selectAll().execute()),
    )
    expect(log).toContain('payments.code_shown_again')
    expect(log).not.toContain(sold.code)
    // Neither the number nor the code is kept readable.
    const kept = await t.as(company, async (ctx) =>
      JSON.stringify(await ctx.tx.selectFrom('payments.valueBuyer').selectAll().execute()),
    )
    expect(kept).not.toContain('501234567')
  })

  it('is found through the guest it was sold to', async () => {
    const guest = await company.owner.call(guestsApi.create, { body: { name: 'Layla', phones: [PHONE] } })
    const sold = await sell({ guestId: guest.id })
    expect(await find(PHONE)).toMatchObject([{ paymentId: sold.paymentId }])
  })

  it('is not shown for another number, nor for a card with nothing left', async () => {
    const sold = await sell({ buyerPhone: PHONE })
    await expect(
      show(sold.paymentId, '0509999999', await approval('payments.find_code')),
    ).rejects.toMatchObject({ status: 404 })
    const manager = await t.person(company, 'manager')
    await manager.call(paymentsApi.openShift, { body: { drawer: 'Till 2', floatFils: 20_000 } })
    await manager.call(paymentsApi.refundValue, {
      params: { id: sold.paymentId },
      body: { refundId: id(), reason: 'Not wanted' },
    })
    await expect(show(sold.paymentId, PHONE, await approval('payments.find_code'))).rejects.toMatchObject({
      code: 'nothing_left',
    })
  })
})
