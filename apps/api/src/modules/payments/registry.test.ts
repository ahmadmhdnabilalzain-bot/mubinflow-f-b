import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { linkKey } from './application/address-key.ts'
import { onlinePayment, startOnlinePayment } from './index.ts'
import { hmacHex } from './infrastructure/signature.ts'
import standin from './standins/stripe.ts'

/** The accounts of payment companies, and what is shared by every driver, on a real database. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
})
afterEach(() => vi.unstubAllGlobals())

const connect = (fields: Record<string, string> = standin.values, provider = 'stripe') =>
  company.owner.call(paymentsApi.saveGateway, { body: { provider, testMode: true, fields } })
const check = () => company.owner.call(paymentsApi.checkGateway, { body: {} })

describe('the account of a payment company', () => {
  it('offers every company with its own fields, and never sends a secret back', async () => {
    const before = await company.owner.call(paymentsApi.gateway)
    expect(before.provider).toBeNull()
    expect(before.companies.map((c) => c.id)).toEqual(expect.arrayContaining(['stripe', 'ziina', 'test']))

    const after = await connect()
    expect(after).toMatchObject({
      provider: 'stripe',
      testMode: true,
      keyHint: standin.values.secretKey?.slice(-4),
      saved: ['secretKey', 'webhookSecret'],
      missing: [],
    })
    expect(after.webhookUrl).toContain('/api/payments/webhooks/')
    const said = JSON.stringify(after)
    for (const secret of Object.values(standin.values)) expect(said).not.toContain(secret)
    const row = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('payments.gateway').selectAll().where('companyId', '=', ctx.companyId).execute(),
    )
    for (const secret of Object.values(standin.values)) expect(JSON.stringify(row)).not.toContain(secret)
  })

  it('keeps a stored key when the field is left empty, and says what is still missing', async () => {
    await connect({ secretKey: 'sk_test_first' })
    const again = await connect({ secretKey: '' })
    expect(again).toMatchObject({ saved: ['secretKey'], missing: ['webhookSecret'], keyHint: 'irst' })
  })

  it('refuses a company it does not know', async () => {
    await expect(connect({}, 'nobody')).rejects.toMatchObject({ code: 'unknown_company' })
  })

  it('turns away what cannot be the key, and names the field', async () => {
    for (const secretKey of ['pk_live_1234567890', 'junk', 'copy this key', 'sk_test_with space']) {
      await expect(connect({ secretKey })).rejects.toMatchObject({
        code: 'key_shape',
        details: { field: 'secretKey' },
      })
    }
    await expect(connect({ secretKey: 'sk_test_fine', webhookSecret: 'sk_test_fine' })).rejects.toMatchObject(
      {
        details: { field: 'webhookSecret' },
      },
    )
    expect((await company.owner.call(paymentsApi.gateway)).provider).toBeNull()
  })

  it('tells in one word whether the keys work', async () => {
    await connect()
    vi.stubGlobal('fetch', standin.open().send)
    await expect(check()).resolves.toEqual({ ok: true, problem: null, fields: [] })
    await connect({ secretKey: 'sk_test_wrong' })
    await expect(check()).resolves.toEqual({ ok: false, problem: 'keys', fields: ['secretKey'] })
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    await expect(check()).resolves.toEqual({ ok: false, problem: 'unreachable', fields: [] })
  })
})

async function paying() {
  const { checkId, totalFils } = await counterOrder(company.owner, [
    { menuItemId: menu.items.latte, qty: 1_000 },
  ])
  const started = await t.as(company, (ctx) =>
    startOnlinePayment(ctx, {
      purpose: 'check',
      checkId,
      amountFils: totalFils,
      tipFils: 0,
      returnPath: '/t/back',
      language: 'en',
    }),
  )
  return { checkId, totalFils, ...started }
}

describe('what every company goes through', () => {
  it('keeps the card also when Stripe’s message arrives before anybody asked', async () => {
    const world = standin.open()
    vi.stubGlobal('fetch', world.send)
    const { webhookUrl } = await connect()
    await paying()
    world.pay('cs_1')
    const message = world.callback('cs_1')
    // Stripe signs with the time it sends.
    const time = Math.floor(Date.parse(await t.as(company, async (ctx) => ctx.now.toISOString())) / 1000)
    const body = message?.rawBody ?? ''
    const answer = await t.app.http.inject({
      method: 'POST',
      url: new URL(webhookUrl as string).pathname,
      headers: {
        'content-type': 'application/json',
        'stripe-signature': `t=${time},v1=${hmacHex(standin.values.webhookSecret as string, `${time}.${body}`)}`,
      },
      payload: body,
    })
    expect(answer.statusCode).toBe(200)
    const paid = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('payments.payment').select(['cardScheme', 'cardArea']).execute(),
    )
    expect(paid).toEqual([{ cardScheme: 'visa', cardArea: 'domestic' }])
  })

  it('books nothing when the company answers about another payment', async () => {
    const world = standin.open()
    vi.stubGlobal('fetch', world.send)
    await connect()
    const { paymentId } = await paying()
    world.pay('cs_1')
    // The same session, now carrying somebody else's number.
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const answer = await world.send(url, init)
      const body = (await answer.json()) as Record<string, unknown>
      return Response.json({ ...body, client_reference_id: crypto.randomUUID() })
    })
    await expect(t.as(company, (ctx) => onlinePayment(ctx, paymentId))).resolves.toMatchObject({
      state: 'in_doubt',
    })
  })

  it('books nothing when the money came in another currency, and asks a person', async () => {
    const world = standin.open()
    vi.stubGlobal('fetch', world.send)
    const { webhookUrl } = await connect()
    const { paymentId, totalFils } = await paying()

    const body = JSON.stringify({
      id: 'evt_usd',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_1',
          status: 'complete',
          payment_status: 'paid',
          amount_total: totalFils,
          currency: 'usd',
        },
      },
    })
    const time = Math.floor(Date.parse(await t.as(company, async (ctx) => ctx.now.toISOString())) / 1000)
    const answer = await t.app.http.inject({
      method: 'POST',
      url: new URL(webhookUrl as string).pathname,
      headers: {
        'content-type': 'application/json',
        'stripe-signature': `t=${time},v1=${hmacHex(standin.values.webhookSecret as string, `${time}.${body}`)}`,
      },
      payload: body,
    })
    expect(answer.statusCode).toBe(200)
    world.pay('cs_1')
    await expect(t.as(company, (ctx) => onlinePayment(ctx, paymentId))).resolves.toMatchObject({
      state: 'in_doubt',
    })
  })

  it('shows a page of ours that posts to the company, and brings the guest home', async () => {
    const world = standin.open()
    vi.stubGlobal('fetch', world.send)
    await connect()
    const { paymentId } = await paying()
    // A company reached by a posted form stores this; the page is drawn from it.
    // Only an address of the company, and a way back of our own, are drawn from it.
    const home = `${t.app.services.guestUrl()}/t/back?payment=1`
    const key = await t.as(company, (ctx) => linkKey(ctx, paymentId))
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('payments.attempt')
        .set({
          payPage: JSON.stringify({
            back: home,
            page: { kind: 'post', action: 'https://api.stripe.com/pay', fields: { order: '<1>' } },
          }),
        })
        .where('id', '=', paymentId)
        .execute(),
    )
    const page = await t.app.http.inject({ method: 'GET', url: `/api/payments/pay-page/${paymentId}/${key}` })
    expect(page.statusCode).toBe(200)
    expect(page.headers['content-security-policy']).toContain("default-src 'none'")
    expect(page.body).toContain('action="https://api.stripe.com/pay"')
    expect(page.body).toContain('value="&#60;1&#62;"')

    const back = await t.app.http.inject({
      method: 'POST',
      url: `/api/payments/return/${paymentId}/${key}?cancelled=1`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'anything=1',
    })
    expect(back.statusCode).toBe(303)
    expect(back.headers.location).toBe(`${home}&cancelled=1`)
    // Coming back proves nothing.
    await expect(t.as(company, (ctx) => onlinePayment(ctx, paymentId))).resolves.toMatchObject({
      state: 'waiting',
    })
  })
})
