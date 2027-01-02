import { type FeeSettingsInput, identityApi, orderingApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

/** Relief from a municipality fee for some days, and Sharjah's limit on free food at hotels. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const charges: FeeSettingsInput = {
  validFrom: '2027-01-01',
  serviceChargeBp: 0,
  serviceChargeChannels: [],
  municipalityFeeBp: 700,
  feeOnServiceCharge: false,
  vatOnFee: true,
  priceBasis: 'all_inclusive',
  acceptServiceChargeWarning: false,
}

it('charges no fee during a relief and charges it again after its last day', async () => {
  const company = await t.company({ alcoholLicensed: true })
  await giveTrn(company)
  const menu = await seedMenu(t, company)
  await company.owner.call(taxApi.saveFeeSettings, {
    body: { ...charges, reliefFrom: '2027-01-01', reliefTo: '2027-01-02' },
  })
  const me = await company.owner.call(identityApi.me)
  const fee = async (who: Client) =>
    (await counterOrder(who, [{ menuItemId: menu.items.margherita, qty: 1_000 }])).order.checks[0]?.totals
      .municipalityFeeFils
  expect(await fee(company.owner)).toBe(0)

  t.clock.set('2027-01-03T08:00:00Z')
  const login = await t.anonymous().call(identityApi.login, {
    body: { email: me.user.email as string, password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  expect(await fee(new Client(t.app, { token: login.token, branchId: company.branchId }))).toBeGreaterThan(0)
  t.clock.set('2027-01-01T08:00:00Z')

  await expect(
    company.owner.call(taxApi.saveFeeSettings, {
      body: { ...charges, reliefFrom: '2027-01-05', reliefTo: '2027-01-04' },
    }),
  ).rejects.toMatchObject({ code: 'bad_period' })
})

it('shows a Sharjah hotel its free food against the limit, and asks for the limit first', async () => {
  const company = await t.company({ emirate: 'SHJ', insideHotel: true })
  await giveTrn(company)
  const menu = await seedMenu(t, company)
  await company.owner.call(taxApi.saveFeeSettings, {
    body: { ...charges, municipalityFeeBp: 1_000, acceptServiceChargeWarning: true },
  })
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
  // One pizza paid for and one given away, on one bill.
  const sold = await counterOrder(company.owner, [
    { menuItemId: menu.items.margherita, qty: 1_000 },
    { menuItemId: menu.items.margherita, qty: 1_000 },
  ])
  const order = await company.owner.call(orderingApi.addDiscount, {
    params: { id: sold.order.id },
    body: { lineId: sold.order.lines[1]?.id, kind: 'free', reason: 'On the house' },
  })
  const check = order.checks[0]
  await company.owner.call(paymentsApi.pay, {
    params: { id: check?.id ?? '' },
    body: { paymentId: newId(), method: 'cash', amountFils: check?.totals.totalFils ?? 0 },
  })
  await t.drainEvents()
  const statement = () => company.owner.call(taxApi.feeStatement, { query: { month: '2027-01' } })

  const asked = await statement()
  // At the menu price less the VAT inside it.
  const pizza = Math.round(((sold.order.lines[0]?.unitPriceFils ?? 0) * 10_000) / 10_500)
  expect(asked.freeFood).toMatchObject({ valueFils: pizza, allowanceBp: null, excessFils: null })

  await company.owner.call(taxApi.saveFeeSettings, {
    body: {
      ...charges,
      municipalityFeeBp: 1_000,
      freeFoodAllowanceBp: 600,
      acceptServiceChargeWarning: true,
    },
  })
  const { freeFood, totals } = await statement()
  const allowed = Math.round((totals.salesFils * 600) / 10_000)
  expect(freeFood?.excessFils).toBe(pizza - allowed)
  expect(freeFood?.feeFils).toBe(Math.round(((pizza - allowed) * 1_000) / 10_000))
})
