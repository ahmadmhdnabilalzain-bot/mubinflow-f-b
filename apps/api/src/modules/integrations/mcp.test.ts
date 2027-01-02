import { identityApi, integrationsApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function ask(key: string, method: string, params?: object, headers: Record<string, string> = {}) {
  const response = await t.app.http.inject({
    method: 'POST',
    url: '/api/mcp',
    headers: { authorization: `Bearer ${key}`, ...headers },
    payload: { jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) },
  })
  return { status: response.statusCode, body: response.statusCode === 202 ? null : response.json() }
}

const keyFor = (company: TestCompany, by: TestCompany['owner'], scopes: string[]) =>
  by.call(integrationsApi.createKey, {
    body: { name: 'Assistant', branchId: company.branchId, scopes: scopes as never, expiresAt: null },
  })

const tools = async (key: string) =>
  ((await ask(key, 'tools/list')).body.result.tools as { name: string }[]).map((tool) => tool.name).sort()

describe('a venue’s own assistant', () => {
  it('reads with a key for reading, and changes nothing', async () => {
    const company = await t.company()
    await seedMenu(t, company)
    const { key } = await keyFor(company, company.owner, ['menu.read', 'orders.read'])

    const hello = await ask(key, 'initialize', { protocolVersion: '2025-06-18' })
    expect(hello.body.result.serverInfo.name).toBe('mubinflow')
    expect(await tools(key)).toEqual(['key', 'menu', 'order', 'orders'])

    const menu = await ask(key, 'tools/call', { name: 'menu', arguments: {} })
    expect(menu.body.result.isError).toBeUndefined()
    expect(JSON.parse(menu.body.result.content[0].text).sections.length).toBeGreaterThan(0)

    const change = await ask(key, 'tools/call', {
      name: 'set_availability',
      arguments: { id: crypto.randomUUID(), available: false },
    })
    expect(change.body.result.isError).toBe(true)

    const logged = await t.as(company, (ctx) =>
      sql<{ call: string }>`select details->>'call' as call from platform.audit
        where action = 'integrations.api_called' order by id`.execute(ctx.tx),
    )
    expect(logged.rows.map((r) => r.call).sort()).toEqual([
      'mcp initialize',
      'mcp tools/call menu',
      'mcp tools/call set_availability refused',
      'mcp tools/list',
    ])
  })

  it('never does more than the person who made the key may do today', async () => {
    const company = await t.company()
    const manager = await t.person(company, 'manager', { name: 'Maya', branchId: company.branchId })
    await company.owner.call(identityApi.updateUser, {
      params: { id: manager.userId },
      body: {
        name: 'Maya',
        language: 'en',
        status: 'active',
        email: 'maya@example.com',
        roles: [{ branchId: null, builtinRole: 'owner', roleId: null }],
      },
    })
    const login = await t.anonymous().call(identityApi.login, {
      body: { email: 'maya@example.com', password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const { key } = await keyFor(company, manager, ['menu.read', 'payments.read'])
    expect(await tools(key)).toEqual(['key', 'menu', 'payments'])

    await company.owner.call(identityApi.updateUser, {
      params: { id: manager.userId },
      body: {
        name: 'Maya',
        language: 'en',
        status: 'disabled',
        email: 'maya@example.com',
        roles: [{ branchId: null, builtinRole: 'waiter', roleId: null }],
      },
    })
    expect(await tools(key)).toEqual(['key'])
    const money = await ask(key, 'tools/call', { name: 'payments', arguments: {} })
    expect(money.body.result.isError).toBe(true)
  })

  it('answers nobody without a key, and no web page', async () => {
    const company = await t.company()
    const { key } = await keyFor(company, company.owner, ['menu.read'])
    expect((await ask('mfk_wrong_key_000000', 'ping')).status).toBe(401)
    expect((await ask(key, 'ping', undefined, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await t.app.http.inject({ method: 'GET', url: '/api/mcp' })).statusCode).toBe(405)
  })
})
