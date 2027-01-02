import {
  CASHBACK_REWARD,
  guestsApi,
  identityApi,
  insightsApi,
  orderingApi,
  paymentsApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../harness.ts'
import { type SeededMenu, seedMenu } from '../menu-fixture.ts'
import { counterOrder, giveTrn } from '../payments-fixture.ts'

/** What stops the people behind the till from paying themselves with the loyalty programme. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Client & { userId: string }
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  await company.owner.call(guestsApi.saveLoyaltySettings, {
    body: {
      pointsPerAed: 1,
      pointValueFils: 5,
      expiryMonths: 12,
      birthdayPoints: 0,
      tiers: [],
      cashbackBp: 1_000,
    },
  })
  cashier = await t.person(company, 'cashier', { name: 'Sami' })
  await t.as(company, (ctx) =>
    ctx.tx
      .updateTable('identity.appUser')
      .set({ phone: '+971501112233' })
      .where('id', '=', cashier.userId)
      .execute(),
  )
})
afterAll(() => t.close())

const guest = (name: string, phone: string) =>
  company.owner.call(guestsApi.create, { body: { name, phones: [phone] } })

/** One bill of the cashier's for this guest, paid by card. */
async function bill(guestId: string) {
  const order = await counterOrder(cashier, [{ menuItemId: menu.items.latte, qty: 1_000 }])
  await cashier.call(orderingApi.attachGuest, { params: { id: order.order.id }, body: { guestId } })
  const paymentId = crypto.randomUUID()
  await cashier.call(paymentsApi.startCard, {
    params: { id: order.checkId },
    body: { paymentId, amountFils: order.totalFils },
  })
  await cashier.call(paymentsApi.cardResult, {
    params: { id: paymentId },
    body: { result: 'approved', detail: 'SLIP' },
  })
  await t.drainEvents()
}
const held = async (id: string) => (await company.owner.call(guestsApi.loyalty, { params: { id } })).state

describe('a member of staff who is their own guest', () => {
  it('earns no points and no money back on a bill taken by staff', async () => {
    const self = await guest('Sami at home', '050 111 2233')
    const other = await guest('Mona', '050 999 0000')
    await bill(self.id)
    await bill(other.id)
    expect(await held(self.id)).toMatchObject({ points: 0, cashbackFils: 0 })
    expect((await held(other.id)).points).toBeGreaterThan(0)
    expect((await held(other.id)).cashbackFils).toBeGreaterThan(0)
    // The money back is offered on their next bill and can be used there, by its marker.
    const next = await counterOrder(cashier, [{ menuItemId: menu.items.latte, qty: 1_000 }])
    await cashier.call(orderingApi.attachGuest, {
      params: { id: next.order.id },
      body: { guestId: other.id },
    })
    await cashier.call(paymentsApi.addReward, {
      params: { id: next.checkId },
      body: { rewardId: CASHBACK_REWARD },
    })
    expect((await held(other.id)).cashbackFils).toBe(0)
  })
})

describe('the same guest on many bills of one person in a day', () => {
  it('is told to those who get alerts, once', async () => {
    const friend = await guest('Friend', '050 555 6666')
    const alerts = async () =>
      (await company.owner.call(identityApi.listNotifications, { query: {} })).items.filter(
        (n) => n.kind === 'insights.guest_cluster',
      )
    for (let i = 0; i < 3; i++) await bill(friend.id)
    expect(await alerts()).toEqual([])
    await bill(friend.id)
    await bill(friend.id)
    const found = await alerts()
    expect(found).toHaveLength(1)
    expect(found[0]?.params).toMatchObject({ name: 'Sami', count: 4 })
    const { rules } = await company.owner.call(insightsApi.alertSettings)
    expect(rules).toContainEqual(expect.objectContaining({ kind: 'guest_cluster', threshold: 4 }))
  })
})
