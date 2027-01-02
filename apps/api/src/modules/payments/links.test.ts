import { inboxApi, ledgerApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import tabby from './standins/tabby.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
const TODAY = '2027-01-01'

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
  cashier = await t.person(company, 'cashier')
})

const id = () => crypto.randomUUID()
const bill = () => counterOrder(cashier, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
const makeLink = async (referenceId: string, amountFils: number, extra: Record<string, unknown> = {}) => {
  const linkId = id()
  await cashier.call(paymentsApi.createPayLink, {
    params: { id: linkId },
    body: { purpose: 'check', referenceId, amountFils, hours: 24, language: 'en', ...extra } as never,
  })
  const [link] = (await cashier.call(paymentsApi.payLinks, { query: { referenceId } })).filter(
    (l) => l.id === linkId,
  )
  return { id: linkId, token: new URL(link?.url ?? 'http://x/').pathname.split('/').pop() ?? '' }
}
const anyone = () => t.anonymous()
const seen = (token: string, payment?: string) =>
  anyone().call(paymentsApi.publicPayLink, { params: { token }, query: payment ? { payment } : {} })
const startPaying = (token: string) =>
  anyone().call(paymentsApi.publicPayLinkPay, { params: { token }, body: { language: 'en' } })
const view = (checkId: string) => cashier.call(paymentsApi.check, { params: { id: checkId } })
const pay = async (token: string) => {
  const { payUrl } = await startPaying(token)
  const back = await payOnline(t, payUrl)
  return seen(token, new URL(back).searchParams.get('payment') ?? undefined)
}

describe('a payment link for a bill', () => {
  it('is paid on the page by somebody who is not signed in, and the till sees it', async () => {
    const order = await bill()
    const link = await makeLink(order.checkId, order.totalFils)
    expect(await seen(link.token)).toMatchObject({ state: 'open', remainingFils: order.totalFils })
    expect(await pay(link.token)).toMatchObject({ state: 'paid', paidFils: order.totalFils })
    expect(await view(order.checkId)).toMatchObject({ status: 'paid' })
    await t.drainEvents()
    const b = await books(company, TODAY)
    expect(Object.values(b).reduce((a, x) => a + x, 0)).toBe(0)
  })

  it('is never paid twice', async () => {
    const order = await bill()
    const link = await makeLink(order.checkId, order.totalFils)
    const [a, b] = await Promise.all([startPaying(link.token), startPaying(link.token)])
    // Pressing twice opens one page.
    expect(a.payUrl).toBe(b.payUrl)
    await payOnline(t, a.payUrl)
    await expect(startPaying(link.token)).rejects.toMatchObject({ code: 'link_closed' })
  })

  it('says that it is for a part of the bill, and leaves the rest open', async () => {
    const order = await bill()
    const link = await makeLink(order.checkId, 1_000)
    expect(await seen(link.token)).toMatchObject({ amountFils: 1_000, billOpenFils: order.totalFils })
    expect(await pay(link.token)).toMatchObject({ state: 'paid', paidFils: 1_000 })
    expect(await view(order.checkId)).toMatchObject({ status: 'open', openFils: order.totalFils - 1_000 })
  })

  it('ends after its time and can be withdrawn', async () => {
    const order = await bill()
    const old = await makeLink(order.checkId, order.totalFils, { hours: 1 })
    t.clock.advance({ hours: 2 })
    expect(await seen(old.token)).toMatchObject({ state: 'expired' })
    await expect(startPaying(old.token)).rejects.toMatchObject({ code: 'link_closed' })

    const other = await makeLink(order.checkId, order.totalFils)
    const { payUrl } = await startPaying(other.token)
    await cashier.call(paymentsApi.withdrawPayLink, { params: { id: other.id } })
    expect(await seen(other.token)).toMatchObject({ state: 'withdrawn' })
    await expect(startPaying(other.token)).rejects.toMatchObject({ code: 'link_closed' })
    // The page that was open is closed too.
    await payOnline(t, payUrl).catch(() => undefined)
    expect(await view(order.checkId)).toMatchObject({ status: 'open', openFils: order.totalFils })
  })

  it('has nothing left to ask when the bill was paid another way', async () => {
    const order = await bill()
    const link = await makeLink(order.checkId, order.totalFils)
    await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    await cashier.call(paymentsApi.pay, {
      params: { id: order.checkId },
      body: { paymentId: id(), method: 'cash', amountFils: order.totalFils },
    })
    expect(await seen(link.token)).toMatchObject({ state: 'closed' })
    await expect(startPaying(link.token)).rejects.toMatchObject({ code: 'link_closed' })
  })

  it('cannot ask for more than is open, and no address is guessed', async () => {
    const order = await bill()
    await expect(makeLink(order.checkId, order.totalFils + 1)).rejects.toMatchObject({ code: 'overpayment' })
    await expect(seen('a'.repeat(32))).rejects.toMatchObject({ status: 404 })
  })
})

describe('sending a link', () => {
  it('writes it to the phone with the sum, and remembers the last digits', async () => {
    const order = await bill()
    const link = await makeLink(order.checkId, order.totalFils)
    await company.owner.call(inboxApi.saveAccount, {
      params: { branchId: company.branchId },
      body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
    })
    await cashier.call(paymentsApi.sendPayLink, { params: { id: link.id }, body: { phone: '0505111222' } })
    const written = await t.as(company, (ctx) => ctx.tx.selectFrom('inbox.message').select('body').execute())
    expect(written.map((m) => m.body).join(' ')).toContain(`/pay/${link.token}`)
    const [listed] = await cashier.call(paymentsApi.payLinks, { query: { referenceId: order.checkId } })
    expect(listed?.sentTo).toBe('1222')
  })
})

describe('a payment link for a house account', () => {
  it('takes what the customer owes', async () => {
    const accountId = id()
    await company.owner.call(ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Creek Offices', limitFils: null },
    })
    const link = await makeLink(accountId, 5_000, { purpose: 'house_account' })
    expect(await pay(link.token)).toMatchObject({ state: 'paid', paidFils: 5_000 })
    await t.drainEvents()
    const b = await books(company, TODAY)
    expect(Object.values(b).reduce((a, x) => a + x, 0)).toBe(0)
  })
})

describe('paying later from a link', () => {
  it('offers the ways that are on beside the card, and only those', async () => {
    await company.owner.call(paymentsApi.saveGateway, { body: { provider: 'tabby', fields: tabby.values } })
    const world = tabby.open()
    const real = globalThis.fetch
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((input, init) =>
        String(input).startsWith('https://api.tabby.ai')
          ? world.send(input as string, init)
          : real(input, init),
      )
    try {
      const order = await bill()
      const link = await makeLink(order.checkId, order.totalFils)
      expect(await seen(link.token)).toMatchObject({ otherWays: [{ id: 'tabby', asksPhone: true }] })
      const later = (provider: string, phone?: string) =>
        anyone().call(paymentsApi.publicPayLinkPay, {
          params: { token: link.token },
          body: { language: 'en', provider, ...(phone ? { phone } : {}) },
        })
      await expect(later('stripe', '0501234567')).rejects.toMatchObject({ code: 'way_refused' })
      await expect(later('tabby')).rejects.toMatchObject({ code: 'phone_needed' })
      expect((await later('tabby', '050 123 4567')).payUrl).toContain('checkout.tabby.example')
    } finally {
      spy.mockRestore()
      await company.owner.call(paymentsApi.saveGateway, { body: { provider: 'tabby', off: true } })
    }
  })
})
