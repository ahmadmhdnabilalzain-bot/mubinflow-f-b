import { paymentsApi, treatsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { expireTreats } from './application/treats.ts'
import { startOnlinePayment } from './index.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T09:00:00Z')
  company = await t.company({ alcoholLicensed: true })
  menu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(treatsApi.save, { body: { online: true, days: 30 } })
})

const branch = () => ({ branchId: company.branchId })
const anyone = () => t.anonymous()
const today = async () => {
  await t.drainEvents()
  return books(company, '2027-01-01')
}

async function buy(requestId = crypto.randomUUID()) {
  const { payUrl } = await anyone().call(treatsApi.buy, {
    params: branch(),
    body: {
      requestId,
      items: [{ menuItemId: menu.items.latte, qty: 2 }],
      buyerName: 'Ali',
      friendName: 'Sara',
      language: 'en',
    },
  })
  return { requestId, payUrl }
}
const bought = (id: string) => anyone().call(treatsApi.bought, { params: { ...branch(), id } })
const tokenOf = (url: string) => new URL(url).searchParams.get('gift') ?? ''
const gift = (token: string) => anyone().call(treatsApi.gift, { params: { ...branch(), token } })

async function paid() {
  const { requestId, payUrl } = await buy()
  await payOnline(t, payUrl)
  const mine = await bought(requestId)
  return { requestId, mine, token: tokenOf(mine.giftUrl ?? '') }
}

describe('treat a friend', () => {
  it('says its last day before paying and offers no alcohol', async () => {
    const page = await anyone().call(treatsApi.page, { params: branch() })
    expect(page.usableUntil).toBe('2027-01-31')
    expect(page.items.map((i) => i.id)).toContain(menu.items.latte)
    expect(page.items.map((i) => i.id)).not.toContain(menu.items.mojito)
  })

  it('is money held for the friend, taken off their bill at the till', async () => {
    const { mine, token, requestId } = await paid()
    expect(mine).toMatchObject({ state: 'open', amountFils: 4_000, leftFils: 4_000 })
    const seen = await gift(token)
    expect(seen).toMatchObject({ friendName: 'Sara', buyerName: 'Ali' })
    expect(seen.code).toHaveLength(4)
    // Money taken ahead is owed, not earned.
    expect((await today())['Guest deposits not yet used']).toBe(-4_000)

    const order = await counterOrder(company.owner, [{ menuItemId: menu.items.latte, qty: 2_000 }])
    const view = await company.owner.call(paymentsApi.check, { params: { id: order.checkId } })
    const deposit = view.deposits.find((d) => d.detail?.includes(`Treat ${seen.code}`))
    expect(deposit).toMatchObject({ leftFils: 4_000 })
    expect(deposit?.detail).toContain('Sara · 2 × Latte')
    await company.owner.call(paymentsApi.pay, {
      params: { id: order.checkId },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'deposit',
        depositId: deposit?.id,
        amountFils: order.totalFils,
        tipFils: 0,
      },
    })
    expect((await bought(requestId)).state).toBe(order.totalFils >= 4_000 ? 'used' : 'open')
  })

  it('can be declined, and then goes back to who paid, once', async () => {
    const { token, requestId } = await paid()
    const refuse = () => anyone().call(treatsApi.refuse, { params: { ...branch(), token } })
    await refuse()
    await refuse()
    expect(await bought(requestId)).toMatchObject({ state: 'refused', leftFils: 0, giftUrl: null })
    expect((await today())['Guest deposits not yet used']).toBeUndefined()
  })

  it('goes back by itself after its last day, and not a day before', async () => {
    const { requestId } = await paid()
    const run = () => t.as(company, (ctx) => expireTreats(ctx))
    t.clock.set('2027-01-31T15:00:00Z')
    await run()
    expect((await bought(requestId)).state).toBe('open')
    t.clock.set('2027-02-01T09:00:00Z')
    await run()
    await run()
    expect((await bought(requestId)).state).toBe('expired')
  })

  it('opens nothing for a link somebody made up, and nothing before it is paid', async () => {
    const { requestId } = await buy()
    expect((await bought(requestId)).state).toBe('waiting')
    await expect(gift(`${requestId}.not-the-key-at-all`)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('is not offered while the branch has it switched off', async () => {
    await company.owner.call(treatsApi.save, { body: { online: false, days: 30 } })
    await expect(anyone().call(treatsApi.page, { params: branch() })).rejects.toMatchObject({
      code: 'not_found',
    })
  })

  it('never shows or gives back money that was paid for something else', async () => {
    const other = crypto.randomUUID()
    // Somebody's deposit for another thing, such as their own booking.
    const { payUrl } = await t.as(company, (ctx) =>
      startOnlinePayment(ctx, {
        purpose: 'deposit',
        reference: other,
        amountFils: 30_000,
        tipFils: 0,
        returnPath: '/x',
        language: 'en',
      }),
    )
    await payOnline(t, payUrl)
    await buy(other)
    expect(await bought(other)).toMatchObject({ state: 'waiting', leftFils: 0, giftUrl: null })
  })

  it('keeps what was chosen when the same request comes back with other dishes', async () => {
    const requestId = crypto.randomUUID()
    await buy(requestId)
    await expect(
      anyone().call(treatsApi.buy, {
        params: branch(),
        body: {
          requestId,
          items: [{ menuItemId: menu.items.latte, qty: 9 }],
          buyerName: 'Ali',
          friendName: 'Sara',
          language: 'en',
        },
      }),
    ).rejects.toMatchObject({ code: 'treat_changed' })
  })
})
