import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { startOnlinePayment } from './index.ts'

/** What reached the bank against what was agreed, on a real database. */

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
})

async function paidOnline() {
  const { checkId, totalFils } = await counterOrder(company.owner, [
    { menuItemId: menu.items.margherita, qty: 1_000 },
  ])
  const { paymentId, payUrl } = await t.as(company, (ctx) =>
    startOnlinePayment(ctx, {
      purpose: 'check',
      checkId,
      amountFils: totalFils,
      tipFils: 0,
      returnPath: '/t/back',
      language: 'en',
    }),
  )
  await payOnline(t, payUrl)
  return { paymentId, totalFils }
}

const agree = (rateBp: number, payoutDays = 2) =>
  company.owner.call(paymentsApi.saveFeeRule, {
    params: { id: crypto.randomUUID() },
    body: {
      method: 'online',
      provider: 'test',
      scheme: null,
      area: null,
      rateBp,
      fixedFils: 100,
      payoutDays,
    },
  })
const report = () => company.owner.call(paymentsApi.feeCheck)

async function payOut(paymentId: string, totalFils: number, feeFils: number) {
  const id = crypto.randomUUID()
  const feeVatFils = Math.round(feeFils / 20)
  await company.owner.call(paymentsApi.recordSettlement, {
    params: { id },
    body: {
      method: 'online',
      provider: 'Test bank',
      date: '2027-01-02',
      netFils: totalFils - feeFils - feeVatFils,
      feeFils,
      feeVatFils,
      paymentIds: [paymentId],
    },
  })
  return id
}

describe('the agreed fee', () => {
  it('lists money that is past its day, and no longer once it is paid out', async () => {
    const { paymentId, totalFils } = await paidOnline()
    await agree(250)
    expect((await report()).late).toEqual([])
    t.clock.set('2027-01-05T08:00:00Z')
    expect((await report()).late).toMatchObject([
      { id: paymentId, amountFils: totalFils, provider: 'test', dueOn: '2027-01-03' },
    ])
    await payOut(paymentId, totalFils, 200)
    expect((await report()).late).toEqual([])
  })

  it('finds a payout that kept too much, says how much and remembers what became of it', async () => {
    const { paymentId, totalFils } = await paidOnline()
    await agree(250)
    const agreed = Math.round((totalFils * 250) / 10_000) + 100
    const id = await payOut(paymentId, totalFils, agreed + 300)
    const [payout] = (await report()).payouts
    expect(payout).toMatchObject({ id, expectedFeeFils: agreed, notCovered: 0, overFils: 315, state: null })
    expect(payout?.lines).toMatchObject([{ amountFils: totalFils, agreedFeeFils: agreed, scheme: null }])

    await company.owner.call(paymentsApi.saveFeeClaim, { params: { id }, body: { state: 'claimed' } })
    await company.owner.call(paymentsApi.saveFeeClaim, { params: { id }, body: { state: 'recovered' } })
    expect((await report()).payouts[0]?.state).toBe('recovered')
  })

  it('claims nothing when no fee covers the payment, and refuses the same fee twice', async () => {
    const { paymentId, totalFils } = await paidOnline()
    await payOut(paymentId, totalFils, 900)
    expect((await report()).payouts[0]).toMatchObject({ notCovered: 1, overFils: 0, lines: [] })
    await agree(250)
    await expect(agree(300)).rejects.toMatchObject({ code: 'fee_rule_twice' })
    const [rule] = await company.owner.call(paymentsApi.feeRules)
    await company.owner.call(paymentsApi.removeFeeRule, { params: { id: rule?.id ?? '' } })
    expect(await company.owner.call(paymentsApi.feeRules)).toEqual([])
  })
})
