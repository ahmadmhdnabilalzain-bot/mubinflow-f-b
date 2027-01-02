import * as contracts from '@mubinflow/contracts'
import { identityApi, operatorAuthApi, operatorStaffApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { operatorOwner, STAFF_PASSWORD, type StaffClient, staffWith } from '../../../test/operator-fixture.ts'
import { totpCode } from '../../platform/crypto.ts'

let t: TestApp
let seller: StaffClient
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
  company = await t.company()
})
afterAll(() => t.close())

const isEndpoint = (value: unknown): value is contracts.Endpoint =>
  typeof value === 'object' && value !== null && 'method' in value && 'path' in value && 'access' in value

/** Every operation of every module, so that a new one is covered the day it is written. */
const ALL: contracts.Endpoint[] = Object.values(contracts as Record<string, unknown>)
  .filter((group): group is Record<string, unknown> => typeof group === 'object' && group !== null)
  .flatMap((group) => Object.values(group).filter(isEndpoint))

const status = async (client: Client, endpoint: contracts.Endpoint) => {
  const params = Object.fromEntries(
    [...endpoint.path.matchAll(/:(\w+)/g)].map(([, name = '']) => [name, crypto.randomUUID()]),
  )
  try {
    await client.call(endpoint, { params, body: {} as never })
    return 200
  } catch (error) {
    return (error as { status?: number }).status ?? 500
  }
}

const notRefused = async (client: Client, endpoints: contracts.Endpoint[]) => {
  const open: string[] = []
  for (const endpoint of endpoints) {
    const got = await status(client, endpoint)
    if (got !== 401) open.push(`${endpoint.method} ${endpoint.path}: ${got}`)
  }
  return open
}

describe('the console is apart from every company', () => {
  const console_ = ALL.filter((e) => e.access === 'operator')
  const companys = ALL.filter((e) => e.access !== 'operator' && e.access !== 'public')

  it('finds the operations to try', () => {
    expect(console_.length).toBeGreaterThanOrEqual(6)
    expect(companys.length).toBeGreaterThan(200)
  })

  it('refuses every console operation to anybody who is not staff', async () => {
    const waiter = await t.person(company, 'waiter')
    for (const client of [t.anonymous(), company.owner, waiter]) {
      expect(await notRefused(client, console_)).toEqual([])
    }
  })

  it('refuses every operation of a company to staff of the seller', async () => {
    const staff = new Client(t.app, { token: seller.token, branchId: company.branchId })
    expect(await notRefused(staff, companys)).toEqual([])
  })

  it('does not take a company password, or give a company session to staff', async () => {
    const me = await company.owner.call(identityApi.me)
    await expect(
      t.anonymous().call(operatorAuthApi.operatorLogin, {
        body: { email: me.user.email ?? '', password: 'correct horse battery' },
      }),
    ).rejects.toMatchObject({ code: 'wrong_login' })
    await expect(
      t.anonymous().call(identityApi.login, { body: { email: seller.email, password: STAFF_PASSWORD } }),
    ).rejects.toMatchObject({ code: 'wrong_login' })
  })

  it('has no console on a server in a venue', async () => {
    const venue = await createTestApp({ nodeKind: 'venue' })
    try {
      await expect(
        venue.anonymous().call(operatorAuthApi.operatorLogin, { body: { email: 'a@b.ae', password: 'x' } }),
      ).rejects.toMatchObject({ status: 404 })
    } finally {
      await venue.close()
    }
  })
})

describe('signing in needs the second step', () => {
  const login = (code?: string, password = STAFF_PASSWORD) =>
    t.anonymous().call(operatorAuthApi.operatorLogin, {
      body: { email: seller.email, password, ...(code ? { code } : {}) },
    })

  it('asks for the code and refuses a wrong one and one used before', async () => {
    t.clock.advance({ minutes: 20 })
    await expect(login()).resolves.toEqual({ next: 'code' })
    const code = totpCode(seller.secret, t.clock.now())
    await expect(login(code === '000000' ? '000001' : '000000')).rejects.toMatchObject({ code: 'wrong_code' })
    await expect(login(code)).resolves.toMatchObject({ next: 'done' })
    await expect(login(code)).rejects.toMatchObject({ code: 'wrong_code' })
  })

  it('does not let the password alone replace the second step', async () => {
    t.clock.advance({ minutes: 20 })
    const secret = 'A'.repeat(32)
    await expect(
      t.anonymous().call(operatorAuthApi.operatorEnrol, {
        body: {
          email: seller.email,
          password: STAFF_PASSWORD,
          secret,
          code: totpCode(secret, t.clock.now()),
        },
      }),
    ).rejects.toMatchObject({ code: 'wrong_code' })
  })

  it('stops guessing', async () => {
    t.clock.advance({ minutes: 20 })
    for (let i = 0; i < 8; i++)
      await expect(login(undefined, 'guess guess')).rejects.toMatchObject({ status: 401 })
    await expect(login()).rejects.toMatchObject({ code: 'too_many_attempts' })
    t.clock.advance({ minutes: 20 })
    await expect(login()).resolves.toEqual({ next: 'code' })
  })

  it('ends the session after twelve hours and on sign-out', async () => {
    const other = await staffWith(t, seller, 'sales')
    await other.call(operatorStaffApi.operatorLogout)
    await expect(other.call(operatorStaffApi.operatorMe)).rejects.toMatchObject({ status: 401 })
    const third = await staffWith(t, seller, 'sales')
    t.clock.advance({ hours: 13 })
    await expect(third.call(operatorStaffApi.operatorMe)).rejects.toMatchObject({ status: 401 })
    // Later tests need the owner.
    const again = await login(totpCode(seller.secret, t.clock.now()))
    if (again.next === 'done') seller.token = again.token
  })
})

describe('roles of the staff', () => {
  it('lets only an owner see and change the staff', async () => {
    const support = await staffWith(t, seller, 'support')
    await expect(support.call(operatorStaffApi.listStaff)).rejects.toMatchObject({ status: 403 })
    await expect(
      support.call(operatorStaffApi.createStaff, {
        body: { name: 'X', email: 'x@seller.example.com', role: 'owner', password: STAFF_PASSWORD },
      }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      support.call(operatorStaffApi.updateStaff, {
        params: { id: support.staffId },
        body: { name: 'X', email: support.email, role: 'owner' },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('keeps one owner, and ends the sessions of somebody who is switched off', async () => {
    const list = await seller.call(operatorStaffApi.listStaff)
    const owner = list.find((p) => p.id === seller.staffId)
    await expect(
      seller.call(operatorStaffApi.updateStaff, {
        params: { id: seller.staffId },
        body: { name: owner?.name ?? '', email: seller.email, role: 'support' },
      }),
    ).rejects.toMatchObject({ code: 'last_owner' })
    const sales = await staffWith(t, seller, 'sales')
    await seller.call(operatorStaffApi.updateStaff, {
      params: { id: sales.staffId },
      body: { name: 'Gone', email: sales.email, role: 'sales', disabled: true },
    })
    await expect(sales.call(operatorStaffApi.operatorMe)).rejects.toMatchObject({ status: 401 })
  })

  it('keeps the tables of the seller away from work done for a company', async () => {
    const rows = await t.as(company, (ctx) => ctx.tx.selectFrom('operator.staff').select('id').execute())
    expect(rows).toEqual([])
  })
})
