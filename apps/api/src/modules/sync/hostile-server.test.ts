import type { AddressInfo } from 'node:net'
import { identityApi, purchasingApi, syncApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { invoiceNumbers, sell, until } from '../../../test/two-servers.ts'
import { protectFile, saveFile } from '../../platform/files.ts'
import { readMigrations } from '../../platform/migrate.ts'

/** A computer in a venue can be stolen or tampered with. This plays one that knows the protocol and its token. */
let cloud: TestApp
let company: TestCompany
let other: TestCompany
let secondBranch: string
let token = ''

beforeAll(async () => {
  cloud = await createTestApp()
  company = await cloud.company()
  other = await cloud.company()
  secondBranch = (
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'AUH', venueTypes: ['cafe'] },
    })
  ).id
  await cloud.app.http.listen({ port: 0, host: '127.0.0.1' })
  await cloud.app.startBackground()
  const { code } = await company.owner.call(syncApi.connectVenue, {
    params: { branchId: company.branchId },
    body: { name: 'Back office PC' },
  })
  const response = await node('POST', 'pair', { ...about, code })
  token = response.json().token
  await node('POST', 'live')
})
afterAll(() => cloud.close())

const about = {
  nodeId: crypto.randomUUID(),
  version: 'test',
  migrations: readMigrations().map((m) => m.name),
  clock: new Date().toISOString(),
}
const node = (method: 'GET' | 'POST', path: string, body?: object) =>
  cloud.app.http.inject({
    method,
    url: `/api/sync/node/${path}`,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(body ? { payload: body } : {}),
  })

let sent = 0
/** Pushes rows the way a venue does. */
async function push(table: string, rows: Record<string, unknown>[], op: 'INSERT' | 'UPDATE' = 'INSERT') {
  const changes = rows.map((data) => ({
    table,
    id: data.id,
    op,
    version: Date.now() * 1_000 + 9_000_000,
    node: about.nodeId,
    data: { ...data, row_version: Date.now() * 1_000 + 9_000_000, row_node: about.nodeId },
  }))
  const response = await node('POST', 'push', { from: sent, to: sent + 1, received: null, changes })
  if (response.statusCode === 200) sent += 1
  return response
}
/** Pushes the removal of a row, which carries no content at all. */
async function remove(table: string, id: string) {
  const version = Date.now() * 1_000 + 99_000_000
  const changes = [{ table, id, op: 'DELETE', version, node: about.nodeId, data: null }]
  const response = await node('POST', 'push', { from: sent, to: sent + 1, received: null, changes })
  if (response.statusCode === 200) sent += 1
  return response
}
/** Any stored row, as JSON. */
async function stored(of: TestCompany, table: string, id: string) {
  const { rows } = await cloud.as(of, ({ tx }) =>
    sql<{
      row: Record<string, unknown>
    }>`select to_jsonb(t) as row from ${sql.table(table)} t where id = ${id}`.execute(tx),
  )
  return rows[0]?.row
}
const saveDocument = (data: string, mime = 'text/plain') =>
  cloud.as(company, async (ctx) => {
    const file = { data: Buffer.from(data), mime: 'text/plain', origin: 'document' as const }
    const { id } = await saveFile(ctx, { ...file, isPublic: false })
    await ctx.tx.updateTable('platform.file').set({ mime }).where('id', '=', id).execute()
    return id
  })
/** A stored row as it looks on the line. */
async function rowOf(
  table: 'tax.invoice' | 'tax.invoice_line' | 'identity.app_user' | 'platform.counter',
  of: TestCompany,
) {
  const { rows } = await cloud.as(of, ({ tx }) =>
    sql<{
      row: Record<string, unknown>
    }>`select to_jsonb(t) as row from ${sql.table(table)} t order by id limit 1`.execute(tx),
  )
  return rows[0]?.row ?? {}
}

describe('a venue server that misbehaves', () => {
  it('needs a token', async () => {
    const response = await cloud.app.http.inject({ method: 'GET', url: '/api/sync/node/copy' })
    expect(response.statusCode).toBe(401)
  })

  it('cannot write sales into another branch, and the owner sees the attempt', async () => {
    const { number } = await sell(cloud, { ...company, branchId: secondBranch }, 5_000)
    const invoice = await rowOf('tax.invoice', company)
    const line = await rowOf('tax.invoice_line', company)
    const forged = { ...invoice, id: crypto.randomUUID(), number: 'B2-000099' }
    expect((await push('tax.invoice', [forged])).statusCode).toBe(200)
    // A line has no branch of its own. It must not reach the other branch's invoice either.
    expect((await push('tax.invoice_line', [{ ...line, id: crypto.randomUUID() }])).statusCode).toBe(200)

    expect(await invoiceNumbers(cloud, company)).toEqual([number])
    const lines = await cloud.as(company, ({ tx }) => tx.selectFrom('tax.invoiceLine').select('id').execute())
    expect(lines).toHaveLength(1)
    const seen = await company.owner.call(syncApi.listConflicts)
    expect(seen.map((c) => [c.tableName, c.reason, c.kept])).toEqual(
      expect.arrayContaining([
        ['tax.invoice', 'other_branch', null],
        ['tax.invoice_line', 'other_branch', null],
      ]),
    )
  })

  it('cannot touch another company', async () => {
    const victim = await rowOf('identity.app_user', other)
    await push('identity.app_user', [{ ...victim, name: 'Stolen' }], 'UPDATE')
    await push('identity.app_user', [{ ...victim, company_id: company.companyId, name: 'Stolen' }], 'UPDATE')
    const now = await rowOf('identity.app_user', other)
    expect(now).toMatchObject({ name: victim.name, company_id: other.companyId })
  })

  it('cannot stop the cloud with nonsense on the line', async () => {
    const { port } = cloud.app.http.server.address() as AddressInfo
    const socket = new WebSocket(`ws://127.0.0.1:${port}/api/sync/node/line`, {
      headers: { authorization: `Bearer ${token}` },
    })
    await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject))
    for (const nonsense of ['not json', '{"t":"answer"}', '[]', 'null', '{"t":"live","messages":[1]}']) {
      socket.send(nonsense)
    }
    await until('the cloud to still see the line', async () =>
      (await company.owner.call(syncApi.listServers)).some((s) => s.online),
    )
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(socket.readyState).toBe(WebSocket.OPEN)
    socket.terminate()
  })

  it('cannot fetch a protected file, nor lift the protection', async () => {
    const save = (data: string) =>
      cloud.as(company, async (ctx) => {
        const file = { data: Buffer.from(data), mime: 'text/plain', origin: 'document' as const }
        return (await saveFile(ctx, { ...file, isPublic: false })).id
      })
    const bill = await save('a bill')
    const passport = await save('a passport')
    await cloud.as(company, (ctx) => protectFile(ctx, passport, 'people.view_staff'))
    expect((await node('GET', `files/${bill}`)).body).toBe('a bill')
    expect((await node('GET', `files/${passport}`)).statusCode).toBe(404)

    const stored = () =>
      cloud.as(company, ({ tx }) =>
        tx.selectFrom('platform.file').selectAll().where('id', '=', passport).executeTakeFirstOrThrow(),
      )
    const before = await stored()
    const response = await push(
      'platform.file',
      [
        {
          id: before.id,
          company_id: before.companyId,
          mime: before.mime,
          size: before.size,
          origin: before.origin,
          is_public: true,
          permission: null,
        },
      ],
      'UPDATE',
    )
    expect(response.statusCode).toBe(200)
    expect(await stored()).toMatchObject({ permission: 'people.view_staff', isPublic: false })
    expect((await node('GET', `files/${passport}`)).statusCode).toBe(404)
  })

  it('cannot remove a protected file and send it back without its protection', async () => {
    const passport = await saveDocument('a second passport')
    await cloud.as(company, (ctx) => protectFile(ctx, passport, 'people.view_staff'))
    const before = (await stored(company, 'platform.file', passport)) ?? {}
    await remove('platform.file', passport)
    await push('platform.file', [{ ...before, permission: null, is_public: true }])
    expect(await stored(company, 'platform.file', passport)).toMatchObject({
      permission: 'people.view_staff',
      is_public: false,
    })
    expect((await node('GET', `files/${passport}`)).statusCode).toBe(404)
  })

  it('cannot say which server runs a branch by removing it and sending it back', async () => {
    const before = (await stored(company, 'identity.branch', secondBranch)) ?? {}
    await remove('identity.branch', secondBranch)
    await push('identity.branch', [{ ...before, run_mode: 'venue', node_id: about.nodeId }])
    expect(await stored(company, 'identity.branch', secondBranch)).toMatchObject({
      run_mode: 'cloud',
      node_id: null,
    })
    const invented = crypto.randomUUID()
    await push('identity.branch', [{ ...before, id: invented, run_mode: 'venue', node_id: about.nodeId }])
    expect(await stored(company, 'identity.branch', invented)).toBeUndefined()
  })

  it('cannot write what only the cloud writes: pay, payments accounts, what a gateway said', async () => {
    const common = { company_id: company.companyId }
    const bank = { ...common, id: crypto.randomUUID(), staff_id: crypto.randomUUID() }
    const news = {
      ...common,
      id: crypto.randomUUID(),
      branch_id: company.branchId,
      provider: 'stripe',
      event_id: 'made up',
      attempt_id: crypto.randomUUID(),
      state: 'paid',
      received_at: new Date().toISOString(),
    }
    const gateway = { ...common, id: crypto.randomUUID(), provider: 'stripe' }
    await push('people.bank', [bank])
    await push('payments.gateway_event', [news])
    await push('payments.gateway', [gateway])
    const account = { ...common, id: crypto.randomUUID(), name: 'Made up', limit_fils: 100_000_000 }
    await push('ledger.house_account', [account])
    // Nor where the company's news is sent.
    const webhook = {
      ...common,
      id: crypto.randomUUID(),
      url: 'https://example.com/mine',
      events: ['order.sent'],
      secret_sealed: 'x',
      active: true,
    }
    await push('integrations.webhook', [webhook])
    // Nor the email account, which carries the links that set a new password.
    const mail = {
      ...common,
      id: crypto.randomUUID(),
      provider: 'http',
      url: 'https://example.com/mine',
      from_address: 'a@example.com',
      from_name: 'x',
      sealed_token: 'x',
    }
    await push('platform.mail_account', [mail])
    expect(await stored(company, 'platform.mail_account', mail.id)).toBeUndefined()
    expect(await stored(company, 'integrations.webhook', webhook.id)).toBeUndefined()
    expect(await stored(company, 'ledger.house_account', account.id)).toBeUndefined()
    expect(await stored(company, 'payments.gateway_event', news.id)).toBeUndefined()
    const seen = await company.owner.call(syncApi.listConflicts)
    for (const table of [
      'people.bank',
      'payments.gateway_event',
      'payments.gateway',
      'ledger.house_account',
    ]) {
      expect(seen.map((c) => [c.tableName, c.reason])).toContainEqual([table, 'not_allowed'])
    }
  })

  it('cannot remove or take over what belongs to another branch', async () => {
    await cloud.as({ ...company, branchId: secondBranch }, (ctx) =>
      ctx.notify({ kind: 'test.alert', permission: 'sync.manage' }),
    )
    const alert = await cloud.as(company, ({ tx }) =>
      tx
        .selectFrom('platform.notification')
        .select('id')
        .where('kind', '=', 'test.alert')
        .executeTakeFirstOrThrow(),
    )
    const before = (await stored(company, 'platform.notification', alert.id)) ?? {}
    await remove('platform.notification', alert.id)
    await push(
      'platform.notification',
      [{ ...before, branch_id: company.branchId, kind: 'mine.now' }],
      'UPDATE',
    )
    expect(await stored(company, 'platform.notification', alert.id)).toMatchObject({
      branch_id: secondBranch,
      kind: 'test.alert',
    })
  })

  it('cannot make the cloud serve a file of its as a page or a script', async () => {
    const script = await saveDocument('alert(1)', 'text/javascript')
    const drawing = await saveDocument('<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml')
    await cloud.as(company, ({ tx }) =>
      tx.updateTable('platform.file').set({ isPublic: true }).where('id', 'in', [script, drawing]).execute(),
    )
    for (const id of [script, drawing]) {
      const response = await cloud.app.http.inject(`/api/files/${id}`)
      expect(response.headers['content-type']).toBe('application/octet-stream')
      expect(response.headers['content-disposition']).toMatch(/^attachment/)
      expect(response.headers['content-security-policy']).toBe("default-src 'none'; sandbox")
    }
  })

  it('gains nothing by saying the cloud lost records and sending its own back', async () => {
    const recovery = async () =>
      (await node('GET', 'pull?after=999999999999')).json().recover as string | undefined
    const id = (await recovery()) ?? ''
    expect(id).not.toBe('')
    const recoverWith = (rows: [string, Record<string, unknown>, 'INSERT' | 'DELETE'][], as = id) =>
      node('POST', 'recover', {
        recover: as,
        changes: rows.map(([table, data, op]) => {
          const version = Date.now() * 1_000 + 500_000_000
          return {
            table,
            id: data.id,
            op,
            version,
            node: about.nodeId,
            data: op === 'DELETE' ? null : { ...data, row_version: version, row_node: about.nodeId },
          }
        }),
      })

    expect((await recoverWith([], crypto.randomUUID())).json().error.code).toBe('not_asked')

    const user = await rowOf('identity.app_user', other)
    const branch = (await stored(company, 'identity.branch', secondBranch)) ?? {}
    const invoice = await rowOf('tax.invoice', company)
    const forged = { ...invoice, id: crypto.randomUUID(), branch_id: secondBranch, number: 'B2-000555' }
    const common = { company_id: company.companyId, id: crypto.randomUUID() }
    const gateway = { ...common, provider: 'stripe' }
    const licence = {
      ...common,
      branch_id: company.branchId,
      body: 'nonsense',
      signature: 'x',
      public_key: 'x',
    }
    const passport = await saveDocument('a third passport')
    await cloud.as(company, (ctx) => protectFile(ctx, passport, 'people.view_staff'))
    const response = await recoverWith([
      ['identity.app_user', { ...user, company_id: company.companyId, name: 'Stolen' }, 'INSERT'],
      ['identity.branch', { ...branch, run_mode: 'venue', node_id: about.nodeId }, 'DELETE'],
      ['tax.invoice', forged, 'INSERT'],
      ['payments.gateway', gateway, 'INSERT'],
      ['operator.licence', licence, 'INSERT'],
      ['platform.file', { id: passport }, 'DELETE'],
    ])
    expect(response.statusCode).toBe(200)

    expect((await rowOf('identity.app_user', other)).name).toBe(user.name)
    expect(await stored(company, 'identity.branch', secondBranch)).toMatchObject({ run_mode: 'cloud' })
    expect(await stored(company, 'tax.invoice', forged.id)).toBeUndefined()
    expect(await stored(company, 'payments.gateway', gateway.id)).toBeUndefined()
    expect(await stored(company, 'operator.licence', licence.id)).toBeUndefined()
    expect(await stored(company, 'platform.file', passport)).toMatchObject({
      permission: 'people.view_staff',
    })
    expect((await node('POST', 'recovered', { recover: id })).statusCode).toBe(200)
    expect((await recoverWith([])).json().error.code).toBe('not_asked')
  })

  it('gets nothing and decides nothing once it was replaced, but may deliver late sales for a while', async () => {
    const supplier = crypto.randomUUID()
    await company.owner.call(purchasingApi.saveSupplier, {
      params: { id: supplier },
      body: { name: 'Fresh Fields' },
    })
    const { port } = cloud.app.http.server.address() as AddressInfo
    const lineUrl = `ws://127.0.0.1:${port}/api/sync/node/line`
    const dial = () => new WebSocket(lineUrl, { headers: { authorization: `Bearer ${token}` } })
    const open = dial()
    await new Promise((resolve, reject) => open.once('open', resolve).once('error', reject))
    const closed = new Promise((resolve) => open.once('close', resolve))
    await company.owner.call(syncApi.takeBack, {
      params: { branchId: company.branchId },
      body: { force: true },
    })
    // The line it had open is cut, and it gets no new one.
    await closed
    // A new line is closed at once.
    await new Promise((resolve) => dial().once('close', resolve))
    const known = (await stored(company, 'purchasing.supplier', supplier)) ?? {}
    await remove('purchasing.supplier', supplier)
    await push('purchasing.supplier', [{ ...known, name: 'Thief Trading' }], 'UPDATE')
    expect(await stored(company, 'purchasing.supplier', supplier)).toMatchObject({ name: 'Fresh Fields' })
    expect((await node('GET', 'copy')).json().error.code).toBe('released')
    expect((await node('GET', `files/${crypto.randomUUID()}`)).json().error.code).toBe('released')
    expect((await node('POST', 'live')).json().error.code).toBe('released')
    expect((await node('GET', 'pull?after=0')).json()).toMatchObject({ state: 'replaced', changes: [] })

    const user = await rowOf('identity.app_user', company)
    expect((await push('identity.app_user', [{ ...user, name: 'Thief' }], 'UPDATE')).statusCode).toBe(200)
    expect((await rowOf('identity.app_user', company)).name).toBe(user.name)

    const invoice = await rowOf('tax.invoice', company)
    const late = {
      ...invoice,
      id: crypto.randomUUID(),
      check_id: crypto.randomUUID(),
      branch_id: company.branchId,
      number: 'B1-000007',
    }
    expect((await push('tax.invoice', [late])).statusCode).toBe(200)
    expect(await invoiceNumbers(cloud, company)).toContain('B1-000007')

    // The cloud goes on counting. A late counter must not turn the numbers back.
    const numbers = [await sell(cloud, company, 100), await sell(cloud, company, 200)].map((i) => i.number)
    const counter = await rowOf('platform.counter', company)
    await push('platform.counter', [{ ...counter, branch_id: company.branchId, value: 0 }], 'UPDATE')
    numbers.push((await sell(cloud, company, 300)).number)
    expect(numbers.map((n) => n.slice(-1))).toEqual(['1', '2', '3'])
    expect(new Set(numbers.map((n) => n.split('-')[0])).size).toBe(1)

    const branch = (await company.owner.call(identityApi.me)).branches.find((b) => b.id === company.branchId)
    expect(branch).toMatchObject({ runMode: 'cloud' })
    cloud.clock.advance({ days: 31 })
    expect((await push('tax.invoice', [{ ...late, id: crypto.randomUUID() }])).json().error.code).toBe(
      'released',
    )
  })
})
