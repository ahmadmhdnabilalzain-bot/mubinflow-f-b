import { identityApi, integrationsApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { deliverWebhooks, setWebhookTransport } from './index.ts'

/** A venue with its own server tells its own news, to addresses set in the cloud. */

let servers: Awaited<ReturnType<typeof createTwoServers>>
let venue: Client
const fromCloud: string[] = []
const fromVenue: string[] = []
let key = ''

beforeAll(async () => {
  servers = await createTwoServers()
  const { owner, branchId } = servers.company
  await owner.call(integrationsApi.createWebhook, {
    body: { branchId, url: 'https://example.com/hooks', events: ['order.sent'] },
  })
  key = (
    await owner.call(integrationsApi.createKey, {
      body: { name: 'Site', branchId, scopes: ['orders.write', 'menu.read'], expiresAt: null },
    })
  ).key
  await servers.cloud.drainEvents()
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  venue = new Client(servers.venue.app, { token: login.token, branchId })
  for (const [app, into] of [
    [servers.cloud, fromCloud],
    [servers.venue, fromVenue],
  ] as const) {
    setWebhookTransport(app.app.services, async (_url, _headers, body) => {
      into.push(body)
      return 200
    })
  }
}, 60_000)
afterAll(() => servers.close())

const call = (app: typeof servers.cloud, url: string, body?: object) =>
  app.app.http.inject({
    method: body ? 'POST' : 'GET',
    url: `/api/v1${url}`,
    headers: { authorization: `Bearer ${key}` },
    ...(body ? { payload: body } : {}),
  })

it('sends the news of the venue from the venue, once', async () => {
  const order = await venue.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
  await venue.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: servers.menu.items.latte, qty: 1000 }], send: true },
  })
  await servers.venue.drainEvents()
  await until('the order to reach the cloud', async () =>
    (await servers.company.owner.call(orderingApi.board, { branchId: servers.company.branchId })).orders.some(
      (o) => o.id === order.id,
    ),
  )
  await servers.cloud.drainEvents()
  await deliverWebhooks(servers.venue.app.services)
  await deliverWebhooks(servers.cloud.app.services)
  expect(fromVenue).toHaveLength(1)
  expect(fromCloud).toEqual([])
}, 60_000)

it('has no keys at the venue, and takes no order for it in the cloud', async () => {
  expect((await call(servers.venue, '/menu')).statusCode).toBe(401)
  expect((await call(servers.cloud, '/menu')).statusCode).toBe(200)
  const order = await call(servers.cloud, '/orders', {
    reference: 'a',
    lines: [{ itemId: servers.menu.items.latte, qty: 1 }],
  })
  expect(order.json()).toMatchObject({ error: { code: 'branch_elsewhere' } })
})
