import { identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { totpCode } from '../../platform/crypto.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

describe('signing up and in', () => {
  it('creates the company, its branch and an owner who can do everything', async () => {
    const me = await company.owner.call(identityApi.me)
    expect(me.company.status).toBe('trial')
    expect(me.branches).toHaveLength(1)
    expect(me.brands).toHaveLength(1)
    expect(me.permissions).toContain('identity.manage_company')
  })

  it('refuses a wrong password and locks after repeated guesses', async () => {
    const other = await t.company()
    const { user } = await other.owner.call(identityApi.me)
    const attempt = (password: string) =>
      t.anonymous().call(identityApi.login, { body: { email: user.email ?? '', password } })
    for (let i = 0; i < 8; i++) await expect(attempt('wrong')).rejects.toMatchObject({ code: 'wrong_login' })
    await expect(attempt('correct horse battery')).rejects.toMatchObject({ code: 'too_many_attempts' })
    t.clock.advance({ minutes: 16 })
    await expect(attempt('correct horse battery')).resolves.toMatchObject({ next: 'done' })
  })

  it('asks for a code once two-step sign-in is on', async () => {
    const other = await t.company()
    const { secret } = await other.owner.call(identityApi.startTwoStep)
    await other.owner.call(identityApi.confirmTwoStep, {
      body: { secret, code: totpCode(secret, t.clock.now()) },
    })
    const { user } = await other.owner.call(identityApi.me)
    const body = { email: user.email ?? '', password: 'correct horse battery' }
    await expect(t.anonymous().call(identityApi.login, { body })).resolves.toEqual({ next: 'code' })
    await expect(
      t.anonymous().call(identityApi.login, { body: { ...body, code: totpCode(secret, t.clock.now()) } }),
    ).resolves.toMatchObject({ next: 'done' })
  })

  it('signs out for good', async () => {
    const other = await t.company()
    await other.owner.call(identityApi.logout)
    await expect(other.owner.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
  })
})

describe('companies are separate', () => {
  it('never shows or changes another company’s data', async () => {
    const rival = await t.company()
    const person = await t.person(rival, 'waiter')
    const users = await company.owner.call(identityApi.listUsers)
    expect(users.map((u) => u.id)).not.toContain(person.userId)
    await expect(
      company.owner.call(identityApi.updateBranch, {
        params: { id: rival.branchId },
        body: { name: 'Mine now', emirate: 'DXB', venueTypes: ['bar'] },
      }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      company.owner.call(identityApi.listDevices, { branchId: rival.branchId }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('is enforced by the database itself, not only by the code', async () => {
    const rival = await t.company()
    const seen = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('identity.branch').select('companyId').execute(),
    )
    expect(new Set(seen.map((b) => b.companyId))).toEqual(new Set([company.companyId]))
    await expect(
      t.as(company, (ctx) =>
        ctx.tx
          .insertInto('identity.brand')
          .values({ id: ctx.newId(), companyId: rival.companyId, name: 'x' })
          .execute(),
      ),
    ).rejects.toThrow(/row-level security/)
    const unscoped = await t.app.services.db.selectFrom('identity.branch').select('id').execute()
    expect(unscoped).toEqual([])
  })

  it('has tenant isolation on every table that belongs to a company', async () => {
    const { rows } = await t.app.services.pool.query<{ name: string }>(`
      select n.nspname || '.' || c.relname as name
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped
      where c.relkind = 'r' and not c.relrowsecurity and n.nspname not in ('pg_catalog', 'information_schema')`)
    expect(
      rows.map((r) => r.name).filter((n) => !['platform.node', 'identity.login_attempt'].includes(n)),
    ).toEqual([])
  })
})

describe('people and permissions', () => {
  it('limits a role to its branch', async () => {
    const second = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const manager = await t.person(company, 'manager', { branchId: second.id })
    await expect(manager.call(identityApi.listDevices)).resolves.toEqual([])
    await expect(manager.call(identityApi.listDevices, { branchId: company.branchId })).rejects.toMatchObject(
      { status: 404 },
    )
    expect((await manager.call(identityApi.me)).branches.map((b) => b.id)).toEqual([second.id])
  })

  it('stops a manager from making owners and a waiter from managing people', async () => {
    const manager = await t.person(company, 'manager')
    await expect(
      manager.call(identityApi.createUser, {
        body: { name: 'Sneaky', roles: [{ branchId: null, builtinRole: 'owner', roleId: null }] },
      }),
    ).rejects.toMatchObject({ code: 'owner_only' })
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(identityApi.listUsers)).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('always keeps one owner', async () => {
    const other = await t.company()
    const { user } = await other.owner.call(identityApi.me)
    await expect(
      other.owner.call(identityApi.updateUser, {
        params: { id: user.id },
        body: {
          name: 'Owner',
          email: user.email,
          status: 'disabled',
          roles: [{ branchId: null, builtinRole: 'owner', roleId: null }],
        },
      }),
    ).rejects.toMatchObject({ code: 'last_owner' })
  })

  it('refuses alcohol in Sharjah', async () => {
    await expect(
      company.owner.call(identityApi.createBranch, {
        body: { name: 'Sharjah', emirate: 'SHJ', venueTypes: ['bar'], alcoholLicensed: true },
      }),
    ).rejects.toMatchObject({ status: 422 })
  })
})

describe('tills', () => {
  it('pairs once with a code, then staff sign in with a PIN', async () => {
    const waiter = await t.person(company, 'waiter', { pin: '2468', name: 'Sara' })
    const created = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Front till', kind: 'till' },
    })
    const till = t.anonymous()
    const paired = await till.call(identityApi.pairDevice, { body: { code: created.pairingCode } })
    await expect(
      t.anonymous().call(identityApi.pairDevice, { body: { code: created.pairingCode } }),
    ).rejects.toMatchObject({
      code: 'wrong_code',
    })
    till.deviceToken = paired.deviceToken
    expect((await till.call(identityApi.deviceStaff)).map((s) => s.name)).toContain('Sara')
    await expect(
      till.call(identityApi.pinLogin, { body: { userId: waiter.userId, pin: '0000' } }),
    ).rejects.toMatchObject({
      code: 'wrong_pin',
    })
    till.token = (
      await till.call(identityApi.pinLogin, { body: { userId: waiter.userId, pin: '2468' } })
    ).token
    const me = await till.call(identityApi.me)
    expect(me).toMatchObject({ user: { name: 'Sara' }, device: { name: 'Front till' } })

    await company.owner.call(identityApi.revokeDevice, { params: { id: created.device.id } })
    await expect(till.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
  })

  it('lets a manager approve one action with a PIN, once', async () => {
    await t.person(company, 'manager', { pin: '9182', name: 'Mona' })
    const waiter = await t.person(company, 'waiter')
    await expect(
      waiter.call(identityApi.approve, { body: { pin: '1111', permission: 'identity.manage_users' } }),
    ).rejects.toMatchObject({ code: 'not_approved' })
    const approval = await waiter.call(identityApi.approve, {
      body: { pin: '9182', permission: 'identity.manage_users' },
    })
    expect(approval.approverName).toBe('Mona')
  })
})

describe('platform guarantees', () => {
  it('treats a repeated request as one', async () => {
    const body = { name: 'Once', emirate: 'AUH' as const, venueTypes: ['cafe' as const] }
    const first = await company.owner.call(identityApi.createBranch, { body, idempotencyKey: 'abc' })
    const again = await company.owner.call(identityApi.createBranch, { body, idempotencyKey: 'abc' })
    expect(again.id).toBe(first.id)
    const both = await Promise.all(
      [1, 2].map(() => company.owner.call(identityApi.createBranch, { body, idempotencyKey: 'def' })),
    )
    expect(both[0]?.id).toBe(both[1]?.id)
  })

  it('keeps an activity log nobody can change', async () => {
    const log = await company.owner.call(identityApi.listAudit, { query: {} })
    expect(log.items.map((i) => i.action)).toContain('identity.branch_created')
    await expect(
      t.app.services.pool.query(
        "begin; select set_config('app.system','on',true); delete from platform.audit; commit",
      ),
    ).rejects.toThrow(/permission denied|append-only/)
    await t.app.services.pool.query('rollback')
  })

  it('gives numbers without gaps even when many arrive at once', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 20 }, () => t.as(company, (ctx) => ctx.nextNumber('test'))),
    )
    expect([...numbers].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
  })

  it('records changes for other servers only once one is connected', async () => {
    const other = await t.company()
    const count = () =>
      t.as(other, async (ctx) =>
        (await ctx.tx.selectFrom('platform.changeLog').select('tableName').execute()).map((r) => r.tableName),
      )
    expect(await count()).toEqual([])
    const addBranch = (name: string) =>
      other.owner.call(identityApi.createBranch, { body: { name, emirate: 'RAK', venueTypes: ['bar'] } })
    await t.as(other, (ctx) =>
      ctx.tx
        .insertInto('platform.syncPeer')
        .values({ id: ctx.newId(), companyId: other.companyId, kind: 'venue', name: 'Counter PC' })
        .execute(),
    )
    await addBranch('A')
    // Prepared, but nobody has used the code yet.
    expect(await count()).toEqual([])
    await t.as(other, (ctx) =>
      ctx.tx
        .updateTable('platform.syncPeer')
        .set({ state: 'copying' })
        .where('companyId', '=', other.companyId)
        .execute(),
    )
    await addBranch('B')
    expect(await count()).toEqual(expect.arrayContaining(['identity.branch', 'platform.audit']))
  })

  it('describes every operation', async () => {
    const response = await t.app.http.inject('/api/openapi.json')
    expect(response.statusCode).toBe(200)
    expect(Object.keys(response.json().paths)).toContain('/identity/login')
  })
})

it('keeps the number a new owner signs up with', async () => {
  const email = 'with-number@example.com'
  const { token } = await t.anonymous().call(identityApi.signUp, {
    body: {
      companyName: 'Sea View',
      ownerName: 'Maha',
      email,
      password: 'correct horse battery',
      phone: '+971 50 000 0000',
      branch: { name: 'Main', emirate: 'DXB', venueTypes: ['cafe'] },
    },
  })
  const owner = new Client(t.app, { token })
  expect((await owner.call(identityApi.listUsers))[0]?.phone).toBe('+971 50 000 0000')
})
