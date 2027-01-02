import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Answer, Request, Transport } from '../../platform/connectors/connector.ts'
import { deliveryCompanies, deliveryCompany } from './infrastructure/delivery/registry.ts'

/** What every company that brings orders must do, asked of a stand-in. */

const NOW = new Date('2027-01-01T09:00:00Z')
const VALUES: Record<string, string> = {
  environment: 'staging',
  clientId: 'client',
  clientSecret: 'secret-token',
  accountId: 'acc1',
  locationId: 'loc1',
  webhookSecret: 'hook-secret',
}

function network(answer: (url: URL) => Answer | Error) {
  const calls: { url: URL; request: Request }[] = []
  const send: Transport = async (url, request) => {
    calls.push({ url: new URL(url), request })
    const got = answer(new URL(url))
    if (got instanceof Error) throw got
    return got
  }
  return { calls, send }
}
const works = (url: URL): Answer => ({
  status: 200,
  headers: {},
  text: url.pathname === '/oauth/token' ? '{"access_token":"T1"}' : '{}',
})

it('declares what can be built, and says where nothing can', () => {
  expect(deliveryCompanies.map((c) => c.id)).toEqual(
    expect.arrayContaining(['talabat', 'deliveroo', 'careem', 'noon', 'keeta', 'smiles', 'urbanpiper']),
  )
  for (const company of deliveryCompanies) {
    expect(company.sources.length).toBeGreaterThan(0)
    expect(company.confirmed).toBe(false)
    // Nothing that pretends: no form and no ability where there is no driver.
    expect(Boolean(company.partnerOnly)).toBe(!company.connect)
    if (!company.connect) expect([company.fields, company.abilities]).toEqual([[], []])
  }
})

describe('deliverect', () => {
  const connect = (send: Transport) => deliveryCompany('deliverect')?.connect?.(VALUES, { send, now: NOW })
  const signed = (body: string, secret = 'hook-secret') => ({
    'x-deliverect-signature': createHmac('sha256', secret).update(body).digest('hex'),
  })
  const read = (body: string, headers = signed(body)) =>
    connect(network(works).send)?.read(headers, Buffer.from(body), '', NOW)

  const order = JSON.stringify({
    _id: 'ord1',
    channelOrderDisplayId: 'TLB-7',
    _created: '2027-01-01T08:59:00',
    decimalDigits: 3,
    items: [
      {
        plu: 'P1',
        name: 'Shawarma',
        quantity: 2,
        price: 25000,
        subItems: [{ plu: 'O1', name: 'Garlic', quantity: 1, price: 2000 }],
      },
    ],
  })

  it('believes only a call signed with the restaurant’s secret', () => {
    expect(read(order, signed(order, 'another'))).toBeNull()
    expect(read(order, { 'x-deliverect-signature': '' })).toBeNull()
    expect(read(`${order} `, signed(order))).toBeNull()
  })

  it('reads an order into fils, a cancellation, and nothing from other news', () => {
    expect(read(order)).toEqual([
      expect.objectContaining({
        type: 'order',
        ref: 'ord1',
        code: 'TLB-7',
        placedAt: '2027-01-01T08:59:00.000Z',
        totalFils: 5400,
        lines: [
          expect.objectContaining({
            sku: 'P1',
            qty: 2,
            unitFils: 2500,
            options: [{ sku: 'O1', name: 'Garlic', qty: 1, priceFils: 200 }],
          }),
        ],
      }),
    ])
    expect(read('{"orderId":"ord1","status":110}')).toEqual([{ type: 'cancel', ref: 'ord1' }])
    expect(read('{"orderId":"ord1","courier":{}}')).toEqual([])
    expect(() => read('{"items":[]}')).toThrow()
  })

  it('signs in once, then answers, opens, closes and says what is sold out', async () => {
    const net = network(works)
    const app = connect(net.send)
    const reply = (kind: 'accept' | 'store' | 'availability', content: Record<string, unknown>) =>
      app?.send({ kind, ref: 'ord1', storeRef: null, content })
    await expect(reply('accept', {})).resolves.toEqual({ ok: true })
    await reply('store', { state: 'busy', busyMinutes: 30 })
    await reply('availability', { skus: { soldOut: ['P1'], back: [] } })
    expect(net.calls.map((c) => c.url.pathname)).toEqual([
      '/oauth/token',
      '/orderStatus/ord1',
      '/updateStoreStatus/loc1',
      '/products/snoozeByPlus',
    ])
    expect(new Set(net.calls.map((c) => c.url.host))).toEqual(new Set(['api.staging.deliverect.com']))
    expect(net.calls.every((c) => !c.url.href.includes('secret-token'))).toBe(true)
    expect(JSON.parse(net.calls[2]?.request.body ?? '')).toEqual({ isActive: true, prepTime: 30 })
    expect(net.calls[3]?.request.headers?.authorization).toBe('Bearer T1')
  })

  it('takes a refusal, a broken answer and silence as not told', async () => {
    const failures: ((url: URL) => Answer | Error)[] = [
      () => ({ status: 401, headers: {}, text: '' }),
      () => ({ status: 200, headers: {}, text: '<html>' }),
      (url) => (url.pathname === '/oauth/token' ? works(url) : { status: 500, headers: {}, text: '' }),
      () => new Error('timed out'),
    ]
    for (const answer of failures) {
      const result = await connect(network(answer).send)?.send({
        kind: 'accept',
        ref: 'ord1',
        storeRef: null,
        content: {},
      })
      expect(result).toMatchObject({ ok: false })
    }
  })
})
