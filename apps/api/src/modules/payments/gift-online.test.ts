import { inboxApi, paymentsApi, giftPublicApi as shop } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { books, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { unzip } from '../../../test/wallet-zip.ts'
import { deliverOutbox } from '../inbox/index.ts'
import { testOutbox } from '../inbox/infrastructure/providers.ts'

// A guest buys a gift card on the restaurant's page and a friend gets the code by text message. The card exists only
// once the payment company says the money arrived.

let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  await t.app.startBackground()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  testOutbox.length = 0
  company = await t.company()
  await giveTrn(company)
})

const branch = () => ({ branchId: company.branchId })
const switchOn = () => company.owner.call(paymentsApi.saveGiftPage, { body: { online: true } })
const connect = async () => {
  await useTestGateway(company)
  await company.owner.call(inboxApi.saveAccount, {
    params: branch(),
    body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
  })
}
const open = async () => {
  await connect()
  await switchOn()
}
const order = (over: Record<string, unknown> = {}) => ({
  requestId: crypto.randomUUID(),
  amountFils: 10_000,
  buyerName: 'Sara',
  buyerPhone: '0501111222',
  friendName: 'Omar',
  friendPhone: '0505111333',
  note: 'Happy birthday',
  language: 'en' as const,
  ...over,
})
const buy = (body = order()) => t.anonymous().call(shop.buy, { params: branch(), body })
const status = (id: string) => t.anonymous().call(shop.status, { params: { ...branch(), id } })
const toFriend = () => testOutbox.filter((m) => m.to === '+971505111333')
const settle = async () => {
  await t.drainEvents()
  await deliverOutbox(t.app.services)
}
const cards = async () => (await company.owner.call(paymentsApi.valueSales, {})).length

describe('the page', () => {
  it('opens only once the gateway and text messages are connected and the owner switched it on', async () => {
    const page = () => t.anonymous().call(shop.page, { params: branch() })
    await expect(page()).rejects.toMatchObject({ status: 404 })
    await expect(switchOn()).rejects.toMatchObject({ code: 'online_payments_off' })
    await useTestGateway(company)
    await expect(switchOn()).rejects.toMatchObject({ code: 'no_text_messages' })
    await connect()
    await switchOn()
    expect(await page()).toMatchObject({ minFils: 5_000, maxFils: 200_000 })
  })

  it('is closed and takes no money while the branch is paused', async () => {
    await open()
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('identity.branch')
        .set({ status: 'paused' })
        .where('id', '=', company.branchId)
        .execute(),
    )
    await expect(buy()).rejects.toMatchObject({ status: 404 })
  })
})

describe('buying for a friend', () => {
  it('makes the card when the money arrives, once, owes it and sends the friend the code', async () => {
    await open()
    const body = order()
    const { payUrl } = await buy(body)
    await settle()
    expect(await status(body.requestId)).toMatchObject({ state: 'waiting', code: null })
    await expect(
      t.anonymous().call(shop.wallet, { params: { ...branch(), id: body.requestId } }),
    ).rejects.toMatchObject({ status: 404 })
    expect(toFriend()).toHaveLength(0)

    await payOnline(t, payUrl)
    await settle()
    const done = await status(body.requestId)
    expect(done).toMatchObject({ state: 'paid', friendName: 'Omar', amountFils: 10_000 })
    const wallet = await t.anonymous().call(shop.wallet, { params: { ...branch(), id: body.requestId } })
    const pass = unzip(wallet.apple ?? '')['pass.json']?.toString() ?? ''
    expect(pass).toContain(done.code ?? 'no code')
    expect(pass).toContain('AED 100.00')
    expect(done.code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/)
    const cashier = await t.person(company, 'cashier')
    expect(await cashier.call(paymentsApi.giftCard, { body: { code: done.code ?? '' } })).toEqual({
      kind: 'gift_card',
      balanceFils: 10_000,
    })
    expect(toFriend()).toHaveLength(1)
    expect(toFriend()[0]?.text).toContain(done.code)
    expect(toFriend()[0]?.text).toContain('Sara')
    expect(toFriend()[0]?.text).toContain('Happy birthday')
    // Asking again changes nothing.
    await status(body.requestId)
    await settle()
    expect(toFriend()).toHaveLength(1)
    expect(await cards()).toBe(1)
    expect((await books(company, '2027-01-01'))['Gift cards not yet used']).toBe(-10_000)

    // The code is money: the inbox and the database never show it, and the friend's number is not kept.
    const kept = await t.as(company, async (ctx) => ({
      messages: await ctx.tx.selectFrom('inbox.message').select('body').execute(),
      orders: await ctx.tx.selectFrom('payments.giftOrder').select('friendPhone').execute(),
    }))
    expect(JSON.stringify(kept.messages)).not.toContain(done.code)
    expect(kept.orders).toEqual([{ friendPhone: null }])

    // The buyer's page shows it for a day.
    t.clock.set('2027-01-02T09:00:00Z')
    expect((await status(body.requestId)).code).toBeNull()
    await expect(
      t.anonymous().call(shop.wallet, { params: { ...branch(), id: body.requestId } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(buy(body)).rejects.toMatchObject({ code: 'check_paid' })
  })

  it('is given back by a manager to the way it was paid, and stops working', async () => {
    await open()
    const body = order()
    await payOnline(t, (await buy(body)).payUrl)
    await settle()
    const { code } = await status(body.requestId)
    const [sale] = await company.owner.call(paymentsApi.valueSales, {})
    expect(sale).toMatchObject({ method: 'online', amountFils: 10_000, leftFils: 10_000 })
    await company.owner.call(paymentsApi.refundValue, {
      params: { id: sale?.paymentId ?? '' },
      body: { refundId: crypto.randomUUID(), reason: 'Bought by mistake' },
    })
    await settle()
    const cashier = await t.person(company, 'cashier')
    expect((await cashier.call(paymentsApi.giftCard, { body: { code: code ?? '' } })).balanceFils).toBe(0)
    expect((await books(company, '2027-01-01'))['Gift cards not yet used']).toBeUndefined()
  })

  it('makes no card when the payment is declined, and lets the buyer try again', async () => {
    await open()
    const body = order()
    await payOnline(t, (await buy(body)).payUrl, 'decline')
    await settle()
    expect(await status(body.requestId)).toMatchObject({ state: 'failed', code: null })
    expect(await cards()).toBe(0)
    await payOnline(t, (await buy(body)).payUrl)
    await settle()
    expect((await status(body.requestId)).state).toBe('paid')
    expect(await cards()).toBe(1)
  })

  it('gives the same page to a second press, and nothing to somebody else with the same number', async () => {
    await open()
    const body = order()
    const first = await buy(body)
    expect((await buy(body)).payUrl).toBe(first.payUrl)
    await expect(buy({ ...body, buyerPhone: '0509999999' })).rejects.toMatchObject({ status: 404 })
  })

  it('refuses amounts outside the limits and a link in the words sent', async () => {
    await open()
    await expect(buy(order({ amountFils: 4_900 }))).rejects.toMatchObject({ status: 422 })
    await expect(buy(order({ amountFils: 200_100 }))).rejects.toMatchObject({ status: 422 })
    await expect(buy(order({ note: 'see http://bad.example' }))).rejects.toMatchObject({ status: 422 })
    await expect(buy(order({ friendName: 'www.bad.example' }))).rejects.toMatchObject({ status: 422 })
    await expect(buy(order({ friendPhone: '12' }))).rejects.toMatchObject({ status: 422 })
  })
})
