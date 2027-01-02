import { devicesApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { json } from '../../platform/db.ts'
import { safeUrl } from '../../platform/log-safe.ts'
import { accountOf } from './application/account.ts'
import { checkBack } from './application/online.ts'
import { startOnlinePayment } from './index.ts'
import { type Fetch, GatewayUnreachable, requestGateway } from './infrastructure/gateway.ts'
import tap from './standins/tap.ts'
import ziina from './standins/ziina.ts'

// What an outsider, a dishonest guest, cashier or payment company might try.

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
})
afterEach(() => vi.unstubAllGlobals())

const id = () => crypto.randomUUID()
const later = (minutes: number) =>
  t.clock.set(new Date(Date.parse('2027-01-01T08:00:00Z') + minutes * 60_000).toISOString())

/** Connects a company's stand-in, with the keys it expects unless some are left out. */
async function connect(standin: typeof ziina, provider: 'ziina' | 'tap') {
  const world = standin.open()
  const seen: RequestInit[] = []
  let change = (_url: string, body: string) => body
  const send = (async (url: string, init: RequestInit = {}) => {
    seen.push(init)
    const answer = await world.send(url, init)
    return new Response(change(url, await answer.text()), { status: answer.status })
  }) as unknown as Fetch
  vi.stubGlobal('fetch', send)
  await company.owner.call(paymentsApi.saveGateway, {
    body: { provider, fields: { secretKey: standin.values.secretKey as string } },
  })
  return {
    world,
    seen,
    answersChange: (next: typeof change) => {
      change = next
    },
  }
}

const order = () => counterOrder(company.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
const start = (checkId: string, amountFils: number) =>
  t.as(company, (ctx) =>
    startOnlinePayment(ctx, {
      purpose: 'check',
      checkId,
      amountFils,
      tipFils: 0,
      returnPath: '/bill/private-key-of-the-guest',
      language: 'en',
    }),
  )
const attempt = (paymentId: string) =>
  t.as(company, (ctx) =>
    ctx.tx.selectFrom('payments.attempt').selectAll().where('id', '=', paymentId).executeTakeFirstOrThrow(),
  )
const recorded = () => t.as(company, (ctx) => ctx.tx.selectFrom('payments.payment').select('id').execute())
const run = () => t.as(company, checkBack)

describe('a payment page that cannot be closed', () => {
  it('is still asked about after we gave up on it, and money paid late is taken', async () => {
    const { world } = await connect(ziina, 'ziina')
    const bill = await order()
    const { paymentId } = await start(bill.checkId, bill.totalFils)
    later(32)
    await run()
    expect((await attempt(paymentId)).state).toBe('failed')
    world.pay((await attempt(paymentId)).providerRef as string)
    later(45)
    await run()
    expect(await recorded()).toEqual([{ id: paymentId }])
  })
})

describe('what the company answers', () => {
  it('is not booked when it says paid but not how much', async () => {
    const net = await connect(ziina, 'ziina')
    const bill = await order()
    const { paymentId } = await start(bill.checkId, bill.totalFils)
    net.world.pay((await attempt(paymentId)).providerRef as string)
    net.answersChange((_url, body) => body.replace(/"amount":\d+,?/, ''))
    later(2)
    await run()
    expect(await recorded()).toEqual([])
    expect(await attempt(paymentId)).toMatchObject({ state: 'in_doubt', problem: 'amount_differs' })
  })
})

describe('the public addresses', () => {
  it('give nobody who only knows a payment’s number the guest’s private link', async () => {
    await connect(ziina, 'ziina')
    const bill = await order()
    const { paymentId } = await start(bill.checkId, bill.totalFils)
    for (const url of [`/api/payments/return/${paymentId}`, `/api/payments/return/${paymentId}/guess`]) {
      const answer = await t.app.http.inject({ method: 'GET', url })
      expect(answer.statusCode).toBe(404)
      expect(JSON.stringify(answer.headers)).not.toContain('private-key-of-the-guest')
    }
  })

  it('keeps the key of a return address out of the logs', () => {
    expect(safeUrl('/api/payments/return/0192/SECRETKEY')).not.toContain('SECRETKEY')
    expect(safeUrl('/api/payments/pay-page/0192/SECRETKEY')).not.toContain('SECRETKEY')
  })

  it('asks the company nothing about a payment that is not ours', async () => {
    const { world } = await connect(tap, 'tap')
    const account = await t.as(company, (ctx) => accountOf(ctx, 'tap'))
    const answer = await t.app.http.inject({
      method: 'POST',
      url: `/api/payments/webhooks/${account?.id}`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ id: 'chg_made_up' }),
    })
    expect(answer.statusCode).toBe(404)
    expect(world.requests).toHaveLength(0)
  })

  it('draws no page that would run a script or post a form from a stranger’s address', async () => {
    await connect(ziina, 'ziina')
    const bill = await order()
    const { paymentId } = await start(bill.checkId, bill.totalFils)
    // As a venue server that was tampered with would send it up.
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('payments.attempt')
        .set({
          payPage: json({
            back: 'https://stranger.example/',
            page: { kind: 'widget', script: 'https://stranger.example/x.js', brands: 'VISA' },
          }),
        })
        .where('id', '=', paymentId)
        .execute(),
    )
    const key = await t.as(company, async (ctx) =>
      (await ctx.keyedHash(`payments.link:${paymentId}`)).replace(/[^0-9a-z]/gi, '').slice(0, 32),
    )
    for (const page of ['pay-page', 'return']) {
      const answer = await t.app.http.inject({
        method: 'GET',
        url: `/api/payments/${page}/${paymentId}/${key}`,
      })
      expect(answer.statusCode).toBe(404)
    }
  })
})

describe('keys', () => {
  it('are in no error, and go to no other address than the one asked', async () => {
    let init: RequestInit | undefined
    const send = (async (_url: string, given: RequestInit) => {
      init = given
      throw new TypeError(`Headers.append: "Bearer sk_secret\nvalue" is an invalid header value.`)
    }) as unknown as Fetch
    const error = await requestGateway(send, 'https://pay.example/x', { headers: {} }).catch((e) => e)
    expect(error).toBeInstanceOf(GatewayUnreachable)
    expect(error.message).not.toContain('sk_secret')
    expect(init?.redirect).toBe('error')
  })
})

describe('test keys on a live system', () => {
  it('take no guest’s money', async () => {
    const { world } = await connect(ziina, 'ziina')
    await company.owner.call(paymentsApi.saveGateway, { body: { provider: 'ziina', testMode: true } })
    const bill = await order()
    const config = t.app.services.config as { env: string }
    config.env = 'production'
    try {
      await expect(start(bill.checkId, bill.totalFils)).rejects.toMatchObject({ code: 'online_test_mode' })
    } finally {
      config.env = 'test'
    }
    expect(world.requests).toHaveLength(0)
  })
})

describe('a connected card machine', () => {
  it('is not overruled by a cashier who types “approved”', async () => {
    await company.owner.call(devicesApi.addPeripheral, {
      body: { kind: 'terminal', name: 'Front terminal', connection: 'test', provider: 'test', routes: [] },
    })
    await company.owner.call(paymentsApi.saveTillSettings, {
      body: { coinFils: 25, explainAboveFils: 100, terminal: 'connected' },
    })
    const cashier = await t.person(company, 'cashier')
    await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    const bill = await order()
    const paymentId = id()
    await cashier.call(paymentsApi.startCard, {
      params: { id: bill.checkId },
      body: { paymentId, amountFils: bill.totalFils },
    })
    const say = (result: 'approved' | 'declined') =>
      cashier.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result } })
    await expect(say('approved')).rejects.toMatchObject({ status: 403 })
    expect(await recorded()).toEqual([])
    await say('declined')
    await expect(say('approved')).rejects.toMatchObject({ status: 403 })
  })
})
