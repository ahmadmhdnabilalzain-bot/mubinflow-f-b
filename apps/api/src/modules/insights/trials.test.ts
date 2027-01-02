import { catalogApi, identityApi, insightsApi, paymentsApi } from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let co: TestCompany
let menu: Awaited<ReturnType<typeof seedMenu>>
let price: number

/** The clock moves by weeks here, further than a sign-in lasts. */
async function at(moment: string) {
  t.clock.set(moment)
  const login = await t.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  co.owner = new Client(t.app, { token: login.token, branchId: co.branchId, companyId: co.companyId })
}

async function sell(day: string, pizzas: number) {
  await at(`${day}T09:00:00Z`)
  await co.owner
    .call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    .catch(() => null)
  const { checkId } = await counterOrder(co.owner, [
    { menuItemId: menu.items.margherita, qty: pizzas * 1_000 },
    { menuItemId: menu.items.latte, qty: 4_000 },
  ])
  const check = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  await co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: newId(), method: 'cash', amountFils: check.cashDueFils },
  })
  await t.drainEvents()
}

const trials = () => co.owner.call(insightsApi.priceTrials, {})
const sellingPrice = async () =>
  (await co.owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })).items.find(
    (i) => i.id === menu.items.margherita,
  )?.priceFils

beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  menu = await seedMenu(t, co)
  for (let day = '2027-01-01'; day <= '2027-01-14'; day = addDays(day, 1)) await sell(day, 4)
  await at('2027-01-14T12:00:00Z')
  price = (await sellingPrice()) as number
}, 240_000)
afterAll(() => t.close())

describe('trying a price', () => {
  const id = newId()
  const start = () =>
    co.owner.call(insightsApi.startPriceTrial, {
      params: { id },
      body: { itemId: menu.items.margherita, branchId: co.branchId, priceFils: price + 1_000 },
    })

  it('charges the new price from tomorrow, in that branch, and not before', async () => {
    await start()
    await start()
    expect(await sellingPrice()).toBe(price)
    const [trial] = await trials()
    expect(trial).toMatchObject({
      state: 'waiting',
      oldFils: price,
      newFils: price + 1_000,
      startsOn: '2027-01-15',
      endsOn: '2027-01-28',
      answer: null,
    })
    await expect(
      co.owner.call(insightsApi.startPriceTrial, {
        params: { id: newId() },
        body: { itemId: menu.items.margherita, branchId: co.branchId, priceFils: price + 500 },
      }),
    ).rejects.toMatchObject({ code: 'trial_running' })
    await expect(
      co.owner.call(insightsApi.startPriceTrial, {
        params: { id: newId() },
        body: { itemId: menu.items.latte, branchId: co.branchId, priceFils: 0 + (await latte()) },
      }),
    ).rejects.toMatchObject({ code: 'trial_same_price' })
  })

  it('counts the guests while it runs and answers when the two weeks are over', async () => {
    for (let day = '2027-01-15'; day <= '2027-01-28'; day = addDays(day, 1)) await sell(day, 2)
    await at('2027-01-20T12:00:00Z')
    expect(await sellingPrice()).toBe(price + 1_000)
    expect((await trials())[0]).toMatchObject({ state: 'running', answer: null })

    await at('2027-01-29T08:00:00Z')
    expect(await sellingPrice()).toBe(price)
    const [trial] = await trials()
    expect(trial).toMatchObject({
      state: 'ended',
      before: { days: 14, qty: 56_000, bills: 14, qtyPer100Bills: 400_000 },
      during: { days: 14, qty: 28_000, bills: 14, qtyPer100Bills: 200_000 },
    })
    // Half as many at a price ten dirhams up: which way the money went is the same figure the report adds up.
    const report = await co.owner.call(insightsApi.report, {
      params: { report: 'items' },
      query: { from: '2027-01-15', to: '2027-01-28', compare: 'none' },
    })
    const row = report.rows.find((r) => r.key === menu.items.margherita)
    const column = trial?.afterCost ? 'profit_after_cost' : 'net'
    const money = row?.values[report.columns.findIndex((c) => c.key === column)] as number
    expect(trial?.during.perDayFils).toBe(Math.round(money / 14))
    expect(trial?.answer).toMatchObject({ against: 'other_dishes', againstBp: 0 })
    expect(trial?.answer?.verdict).toBe(
      (trial?.during.perDayFils ?? 0) > (trial?.before.perDayFils ?? 0) ? 'up' : 'down',
    )
  })

  it('keeps the price for good when asked', async () => {
    await co.owner.call(insightsApi.keepPriceTrial, { params: { id } })
    expect(await sellingPrice()).toBe(price + 1_000)
    expect((await trials())[0]).toMatchObject({ state: 'kept' })
  })

  it('says it cannot tell when too few were sold, and the old price returns when stopped', async () => {
    const other = newId()
    const was = await latte()
    await co.owner.call(insightsApi.startPriceTrial, {
      params: { id: other },
      body: { itemId: menu.items.latte, branchId: co.branchId, priceFils: was + 200 },
    })
    await at('2027-02-02T08:00:00Z')
    expect(await latte()).toBe(was + 200)
    await co.owner.call(insightsApi.stopPriceTrial, { params: { id: other } })
    expect(await latte()).toBe(was)
    expect((await trials()).find((x) => x.id === other)).toMatchObject({ state: 'stopped', answer: null })
  })

  it('is not for a waiter', async () => {
    const waiter = await t.person(co, 'waiter')
    await expect(waiter.call(insightsApi.priceTrials, {})).rejects.toMatchObject({ code: 'forbidden' })
    await expect(waiter.call(insightsApi.stopPriceTrial, { params: { id: newId() } })).rejects.toMatchObject({
      code: 'forbidden',
    })
  })
})

async function latte(): Promise<number> {
  const menuNow = await co.owner.call(catalogApi.sellableMenu, { query: { channel: 'counter' } })
  return menuNow.items.find((i) => i.id === menu.items.latte)?.priceFils ?? 0
}
