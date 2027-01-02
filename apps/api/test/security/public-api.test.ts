import { catalogApi, identityApi, integrationsApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { signatureHeader } from '../../src/modules/integrations/domain/signing.ts'
import { deliverWebhooks, setWebhookTransport } from '../../src/modules/integrations/index.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../harness.ts'
import { seedMenu } from '../menu-fixture.ts'

/** Software of others: what a key reaches, what it does not, and what is sent out. */

let t: TestApp
let company: TestCompany
let marina = ''
let menu: Awaited<ReturnType<typeof seedMenu>>
const sent: { url: string; headers: Record<string, string>; body: string }[] = []
let answer = 200

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  marina = (
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['cafe'] },
    })
  ).id
  menu = await seedMenu(t, company)
  setWebhookTransport(t.app.services, async (url, headers, body) => {
    sent.push({ url, headers, body })
    return answer
  })
})
beforeEach(() => {
  sent.length = 0
  answer = 200
})
afterAll(() => t.close())

type Scope = Parameters<typeof makeKey>[0][number]
async function makeKey(
  scopes: (
    | 'menu.read'
    | 'menu.write'
    | 'orders.read'
    | 'orders.write'
    | 'invoices.read'
    | 'payments.read'
    | 'stock.read'
    | 'guests.read'
  )[],
  more: { sandbox?: boolean; branchId?: string; expiresAt?: string | null } = {},
) {
  return company.owner.call(integrationsApi.createKey, {
    body: {
      name: 'Our website',
      branchId: more.branchId ?? company.branchId,
      scopes,
      sandbox: more.sandbox ?? false,
      expiresAt: more.expiresAt ?? null,
    },
  })
}
const ALL: Scope[] = [
  'menu.read',
  'menu.write',
  'orders.read',
  'orders.write',
  'invoices.read',
  'payments.read',
  'stock.read',
  'guests.read',
]

const api = async (
  key: string,
  url: string,
  init: { method?: 'GET' | 'PUT' | 'POST'; body?: object } = {},
) => {
  const response = await t.app.http.inject({
    method: init.method ?? 'GET',
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${key}` },
    ...(init.body ? { payload: init.body } : {}),
  })
  return { status: response.statusCode, body: response.json() }
}
const days = '?from=2027-01-01&to=2027-01-02'
const latte = () => ({ itemId: menu.items.latte, qty: 1, choiceIds: [] })
const newOrder = (reference: string) => ({ reference, customerName: 'Mona', lines: [latte()] })

describe('a key', () => {
  it('is shown once and kept only as a fingerprint', async () => {
    const { id, key } = await makeKey(['menu.read'])
    expect(key).toMatch(/^mfk_live_[A-Za-z0-9_-]{40,}$/)
    const listed = await company.owner.call(integrationsApi.keys)
    expect(JSON.stringify(listed)).not.toContain(key.slice(13))
    const stored = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('integrations.apiKey').selectAll().where('id', '=', id).executeTakeFirstOrThrow(),
    )
    expect(JSON.stringify(stored)).not.toContain(key.slice(13))
    expect((await api(key, '')).body).toMatchObject({ branch: { id: company.branchId }, sandbox: false })
  })

  it('is made by whoever runs the company, not by a manager and not from a till', async () => {
    const manager = await t.person(company, 'manager')
    await expect(manager.call(integrationsApi.keys)).rejects.toMatchObject({ status: 403 })
    await expect(
      manager.call(integrationsApi.createKey, {
        body: { name: 'x', branchId: company.branchId, scopes: ['menu.read'], expiresAt: null },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('stops working when stopped, when over, and when it is not one', async () => {
    const stopped = await makeKey(['menu.read'])
    await company.owner.call(integrationsApi.revokeKey, { params: { id: stopped.id } })
    const over = await makeKey(['menu.read'], { expiresAt: '2027-01-01T09:00:00Z' })
    expect((await api(over.key, '/menu')).status).toBe(200)
    t.clock.advance({ hours: 2 })
    for (const key of [
      stopped.key,
      over.key,
      `mfk_live_${'a'.repeat(43)}`,
      'mfk_live_',
      company.owner.token as string,
    ]) {
      expect(await api(key, '/menu')).toMatchObject({
        status: 401,
        body: { error: { code: 'api_key_refused' } },
      })
    }
  })

  it('does only what it was given, and reading never includes writing', async () => {
    const { key } = await makeKey(['menu.read', 'orders.read'])
    expect((await api(key, '/menu')).status).toBe(200)
    expect((await api(key, `/orders${days}`)).status).toBe(200)
    const refused = await Promise.all([
      api(key, '/orders', { method: 'POST', body: newOrder('a') }),
      api(key, `/menu/items/${menu.items.latte}/availability`, { method: 'PUT', body: { available: false } }),
      api(key, `/invoices${days}`),
      api(key, `/payments${days}`),
      api(key, '/stock'),
      api(key, '/guests?search=0501234567'),
    ])
    for (const r of refused)
      expect(r).toMatchObject({ status: 403, body: { error: { code: 'scope_missing' } } })
  })

  it('is not a sign-in to anything else', async () => {
    const { key } = await makeKey(ALL)
    const as = new Client(t.app, { token: key, branchId: company.branchId })
    await expect(as.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
    await expect(as.call(orderingApi.board)).rejects.toMatchObject({ status: 401 })
    await expect(as.call(integrationsApi.keys)).rejects.toMatchObject({ status: 401 })
  })

  it('reaches one branch of one company', async () => {
    const other = await t.company()
    const { key } = await makeKey(ALL, { branchId: marina })
    const here = await makeKey(ALL)
    await api(here.key, '/orders', { method: 'POST', body: newOrder('here-1') })
    const order = (await api(here.key, `/orders${days}`)).body.orders[0]
    expect((await api(key, `/orders${days}`)).body.orders).toEqual([])
    expect((await api(key, `/orders/${order.id}`)).status).toBe(404)
    const theirs = await other.owner.call(integrationsApi.createKey, {
      body: { name: 'Theirs', branchId: other.branchId, scopes: ALL, expiresAt: null },
    })
    expect((await api(theirs.key, `/orders/${order.id}`)).status).toBe(404)
    expect((await api(theirs.key, '/menu')).body.items).toEqual([])
    // Nobody makes a key for a branch of another company.
    await expect(makeKey(['menu.read'], { branchId: other.branchId })).rejects.toMatchObject({ status: 404 })
  })

  it('writes every use in the activity log, also a refused one', async () => {
    const { id, key } = await makeKey(['menu.read'])
    await api(key, '/menu')
    await api(key, '/orders', { method: 'POST', body: { reference: 'x', lines: [] } })
    const calls = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.audit')
        .select('actorName')
        .where('action', '=', 'integrations.api_called')
        .where('entityId', '=', id)
        .execute(),
    )
    expect(calls.map((c) => c.actorName)).toEqual(['API: Our website', 'API: Our website'])
  })

  it('may not ask more than so often', async () => {
    const { key } = await makeKey(['menu.read'])
    let last = 200
    for (let i = 0; i < 121; i++) last = (await api(key, '')).status
    expect(last).toBe(429)
  })
})

describe('an order from outside', () => {
  it('appears on the till, waits for the staff, and is taken once', async () => {
    const { key } = await makeKey(['orders.write', 'orders.read'])
    const [first, again] = await Promise.all([
      api(key, '/orders', { method: 'POST', body: newOrder('web-1') }),
      api(key, '/orders', { method: 'POST', body: newOrder('web-1') }),
    ])
    expect(first.status).toBe(200)
    expect(again.body.id).toBe(first.body.id)
    expect(first.body).toMatchObject({ totalFils: expect.any(Number), lines: [{ qty: 1000, sent: false }] })
    const board = await company.owner.call(orderingApi.board, { branchId: company.branchId })
    expect(board.orders.filter((o) => o.id === first.body.id)).toHaveLength(1)
  })

  it('is priced from the menu and takes nothing that is not on it', async () => {
    const { key } = await makeKey(['orders.write'])
    const cheat = { ...newOrder('web-2'), lines: [{ ...latte(), unitPriceFils: 1, priceFils: 1 }] }
    const made = await api(key, '/orders', { method: 'POST', body: cheat })
    expect(made.body.totalFils).toBeGreaterThan(100)
    const unknown = { reference: 'web-3', lines: [{ itemId: crypto.randomUUID(), qty: 1, choiceIds: [] }] }
    expect((await api(key, '/orders', { method: 'POST', body: unknown })).status).toBe(404)
  })

  it('from a sandbox key reaches no till', async () => {
    const { key } = await makeKey(ALL, { sandbox: true })
    expect(key).toMatch(/^mfk_test_/)
    const before = (await company.owner.call(orderingApi.board, { branchId: company.branchId })).orders.length
    const made = await api(key, '/orders', { method: 'POST', body: newOrder('try-1') })
    expect(made.status).toBe(200)
    expect((await api(key, `/orders/${made.body.id}`)).body.id).toBe(made.body.id)
    const after = (await company.owner.call(orderingApi.board, { branchId: company.branchId })).orders.length
    expect(after).toBe(before)
    // Real orders and records stay out of sight, and nothing is changed.
    const seen = (await api(key, `/orders${days}`)).body.orders
    expect(seen.map((o: { id: string }) => o.id)).toEqual([made.body.id])
    await api(key, `/menu/items/${menu.items.latte}/availability`, {
      method: 'PUT',
      body: { available: false },
    })
    expect(
      (await api(key, '/menu')).body.items.find((i: { id: string }) => i.id === menu.items.latte).soldOut,
    ).toBe(false)
    expect((await api(key, `/invoices${days}`)).body.invoices[0].number).toBe('SANDBOX-1')
    expect((await api(key, '/guests?search=0501234567')).body.guests[0].name).toBe('Sandbox Guest')
  })
})

describe('the other calls', () => {
  it('mark a dish sold out, and answer money and stock for the days asked', async () => {
    const { key } = await makeKey(ALL)
    const url = `/menu/items/${menu.items.latte}/availability`
    expect((await api(key, url, { method: 'PUT', body: { available: false } })).status).toBe(200)
    const board = await company.owner.call(catalogApi.availability, { branchId: company.branchId })
    expect(JSON.stringify(board)).toContain(menu.items.latte)
    await api(key, url, { method: 'PUT', body: { available: true } })
    expect((await api(key, `/invoices${days}`)).body).toEqual({ invoices: [] })
    expect((await api(key, `/payments${days}`)).body).toEqual({ payments: [] })
    expect((await api(key, '/stock')).body).toHaveProperty('levels')
    expect((await api(key, '/payments?from=2026-01-01&to=2027-01-01')).status).toBe(422)
    // A guest is found by a number, never by trying letters.
    expect((await api(key, '/guests?search=mon')).status).toBe(422)
  })

  it('are described, from the contract', async () => {
    const response = await t.app.http.inject({ url: '/api/v1/openapi.json' })
    const doc = response.json()
    expect(Object.keys(doc.paths)).toContain('/api/v1/orders/{id}')
    expect(doc.paths['/api/v1/orders'].post['x-scope']).toBe('orders.write')
  })
})

describe('webhooks', () => {
  const hook = (
    url = 'https://example.com/hooks',
    events: ('order.sent' | 'invoice.issued')[] = ['order.sent'],
  ) =>
    company.owner.call(integrationsApi.createWebhook, {
      body: { branchId: company.branchId, url, events },
    })
  const deliveries = () => company.owner.call(integrationsApi.deliveries)
  const clear = () =>
    t.as(company, async (ctx) => {
      await ctx.tx.deleteFrom('integrations.delivery').execute()
      await ctx.tx.deleteFrom('integrations.webhook').execute()
    })
  beforeEach(clear)

  it('are never sent inside our own network', async () => {
    for (const url of [
      'http://example.com/x',
      'https://127.0.0.1/x',
      'https://10.0.0.5/x',
      'https://[::1]/x',
      'https://169.254.169.254/latest',
      'https://localhost/x',
    ]) {
      await expect(hook(url), url).rejects.toMatchObject({ code: 'address_refused' })
    }
  })

  it('are signed, carry no guest, and are queued once', async () => {
    const { secret } = await hook()
    const order = await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'takeaway', customerName: 'Secret Name', phone: '0501234567' },
      branchId: company.branchId,
    })
    await company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1000 }], send: true },
      branchId: company.branchId,
    })
    await t.drainEvents()
    await deliverWebhooks(t.app.services)
    await deliverWebhooks(t.app.services)
    expect(sent).toHaveLength(1)
    const [message] = sent
    expect(message?.headers['mubinflow-signature']).toBe(
      signatureHeader(secret, message?.body ?? '', t.clock.now()),
    )
    expect(message?.body).toContain(order.id)
    expect(message?.body).not.toContain('Secret Name')
    expect(message?.body).not.toContain('0501234567')
    expect(await deliveries()).toMatchObject([{ state: 'delivered', attempts: 1, responseCode: 200 }])
  })

  it('are tried again with growing waits, then given up, and can be sent again', async () => {
    const { id } = await hook()
    answer = 500
    await company.owner.call(integrationsApi.testWebhook, { params: { id } })
    for (const minutes of [1, 5, 30, 120, 720, 1440]) {
      await deliverWebhooks(t.app.services)
      const tried = sent.length
      t.clock.advance({ seconds: minutes * 60 - 1 })
      await deliverWebhooks(t.app.services)
      expect(sent.length).toBe(tried)
      t.clock.advance({ seconds: 1 })
    }
    await deliverWebhooks(t.app.services)
    expect(sent).toHaveLength(7)
    const [failed] = await deliveries()
    expect(failed).toMatchObject({ state: 'failed', attempts: 7, responseCode: 500 })
    answer = 204
    await company.owner.call(integrationsApi.sendAgain, { params: { id: failed?.id ?? '' } })
    await deliverWebhooks(t.app.services)
    expect(await deliveries()).toMatchObject([{ state: 'delivered' }])
  })

  it('stop when paused or removed', async () => {
    const { id } = await hook()
    await company.owner.call(integrationsApi.testWebhook, { params: { id } })
    await company.owner.call(integrationsApi.removeWebhook, { params: { id } })
    await deliverWebhooks(t.app.services)
    expect(sent).toEqual([])
    expect(await deliveries()).toMatchObject([{ state: 'failed' }])
  })
})
