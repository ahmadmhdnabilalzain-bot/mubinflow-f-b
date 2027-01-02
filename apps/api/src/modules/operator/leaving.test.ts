import { inflateRawSync } from 'node:zlib'
import {
  customersApi,
  guestsApi,
  identityApi,
  leavingApi,
  operatorAuthApi,
  statusApi,
  subscriptionApi,
  supportAccessApi,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { operatorOwner, STAFF_PASSWORD, type StaffClient, staffWith } from '../../../test/operator-fixture.ts'
import { totpCode } from '../../platform/crypto.ts'
import { csv } from './domain/csv.ts'

let t: TestApp
let seller: StaffClient

beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
})
afterAll(() => t.close())

const today = () => t.clock.now().toISOString().slice(0, 10)
const signUp = async () => {
  const company = await t.company()
  await t.drainEvents()
  const me = await company.owner.call(identityApi.me)
  return { ...company, email: me.user.email ?? '' }
}

const download = (company: TestCompany) =>
  t.app.http.inject({
    method: 'GET',
    url: '/api/operator/export',
    headers: { authorization: `Bearer ${company.owner.token}` },
  })

/** Reads the archive the way any unzip program does, from its list at the end. */
function unzip(data: Buffer): Record<string, string> {
  const end = data.length - 22
  expect(data.readUInt32LE(end)).toBe(0x06054b50)
  let at = data.readUInt32LE(end + 16)
  const found: Record<string, string> = {}
  for (let i = 0; i < data.readUInt16LE(end + 10); i++) {
    const size = data.readUInt32LE(at + 20)
    const nameLength = data.readUInt16LE(at + 28)
    const local = data.readUInt32LE(at + 42)
    const name = data.toString('utf8', at + 46, at + 46 + nameLength)
    const start = local + 30 + data.readUInt16LE(local + 26)
    found[name] = inflateRawSync(data.subarray(start, start + size)).toString('utf8')
    at += 46 + nameLength
  }
  return found
}

const addGuest = (company: TestCompany, name: string) =>
  company.owner.call(guestsApi.create, { body: { name, phones: ['+971501234567'] } })

describe('taking everything along', () => {
  it('hands over the records readable, without passwords, and nobody else’s', async () => {
    const company = await signUp()
    const other = await signUp()
    await addGuest(company, '=cmd()')
    await addGuest(other, 'Somebody Else')
    const response = await download(company)
    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toBe('application/zip')
    const files = unzip(response.rawPayload)
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(['README.txt', 'guests/guest.csv', 'identity/app_user.csv']),
    )
    expect(files['guests/guest.csv']).toContain("'=cmd()")
    const everything = Object.values(files).join('\n')
    expect(everything).not.toContain('Somebody Else')
    expect(everything).not.toContain('scrypt$')
    expect(Object.keys(files)).not.toContain('platform/company_key.csv')
    expect(files['identity/app_user.csv']).not.toMatch(/password_hash|totp/)
  })

  it('is the owner’s alone, not a manager’s and not support’s', async () => {
    const company = await signUp()
    const manager = await t.person(company, 'manager')
    expect((await download({ ...company, owner: manager })).statusCode).toBe(403)
    expect((await t.app.http.inject({ method: 'GET', url: '/api/operator/export' })).statusCode).toBe(401)
    await company.owner.call(supportAccessApi.allowSupport, { body: { hours: 1 } })
    const support = await staffWith(t, seller, 'support')
    const session = await support.call(customersApi.enterAccount, { params: { id: company.companyId } })
    const taken = await t.app.http.inject({
      method: 'GET',
      url: '/api/operator/export',
      headers: { authorization: `Bearer ${session.token}` },
    })
    expect(taken.statusCode).toBe(403)
  })

  it('writes cells that a spreadsheet reads as they were', () => {
    expect(
      csv(
        ['a', 'b'],
        [
          { a: 'one, "two"', b: -5 },
          { a: '@sum', b: null },
        ],
      ),
    ).toBe('\ufeffa,b\r\n"one, ""two""",-5\r\n\'@sum,\r\n')
  })
})

describe('leaving', () => {
  it('gives time to change one’s mind', async () => {
    const company = await signUp()
    const leave = (closeOn: string) => company.owner.call(leavingApi.leave, { body: { closeOn } })
    await expect(leave(addDays(today(), 2))).rejects.toMatchObject({ code: 'leaving_too_soon' })
    await leave(addDays(today(), 10))
    await expect(leave(addDays(today(), 20))).rejects.toMatchObject({ code: 'already_leaving' })
    expect(await company.owner.call(leavingApi.closure)).toMatchObject({
      closeOn: addDays(today(), 10),
      keptYears: 7,
    })
    await company.owner.call(leavingApi.stay)
    expect((await company.owner.call(leavingApi.closure)).closeOn).toBeNull()
    expect((await company.owner.call(subscriptionApi.accountState)).warnings).toEqual([])
  })

  it('does not undo a stop the seller announced', async () => {
    const company = await signUp()
    const id = company.companyId
    t.clock.advance({ seconds: 30 })
    const session = await t.anonymous().call(operatorAuthApi.operatorLogin, {
      body: { email: seller.email, password: STAFF_PASSWORD, code: totpCode(seller.secret, t.clock.now()) },
    })
    if (session.next === 'done') seller.token = session.token
    await seller.call(customersApi.setCustomerPlan, { params: { id }, body: { plan: 'start' } })
    await seller.call(customersApi.suspendCustomer, {
      params: { id },
      body: { from: addDays(today(), 20), reason: 'Unpaid' },
    })
    await company.owner.call(leavingApi.leave, { body: { closeOn: addDays(today(), 10) } })
    await company.owner.call(leavingApi.stay)
    expect((await company.owner.call(subscriptionApi.accountState)).warnings).toEqual([
      { code: 'suspension', on: addDays(today(), 20) },
    ])
  })

  it('erases nobody while the records are held', async () => {
    const company = await signUp()
    await addGuest(company, 'Layla')
    await company.owner.call(leavingApi.holdRecords, { body: { reason: 'Tax audit' } })
    expect((await company.owner.call(leavingApi.closure)).legalHold).toBe('Tax audit')
    await company.owner.call(leavingApi.leave, { body: { closeOn: addDays(today(), 7) } })
    t.clock.advance({ days: 7 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    const guests = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('guests.guest').select(['name', 'erasedAt']).execute(),
    )
    expect(guests).toEqual([{ name: 'Layla', erasedAt: null }])
    await expect(company.owner.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
  })

  it('closes on the day: guests forgotten, nobody signs in, what the law wants stays', async () => {
    const company = await signUp()
    await addGuest(company, 'Layla')
    await company.owner.call(leavingApi.leave, { body: { closeOn: addDays(today(), 7) } })
    t.clock.advance({ days: 6 })
    await t.app.worker.runDueSchedules()
    const kept = () =>
      t.as(company, async (ctx) => ({
        guests: await ctx.tx.selectFrom('guests.guest').select(['name', 'erasedAt']).execute(),
        users: await ctx.tx
          .selectFrom('identity.appUser')
          .select(['name', 'email', 'passwordHash'])
          .execute(),
        audit: await ctx.tx.selectFrom('platform.audit').select('action').execute(),
      }))
    expect((await kept()).guests[0]?.name).toBe('Layla')

    t.clock.advance({ days: 1 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    const after = await kept()
    expect(after.guests).toMatchObject([{ erasedAt: expect.any(String) }])
    expect(after.guests[0]?.name).not.toBe('Layla')
    expect(after.users).toEqual([{ name: 'Owner', email: null, passwordHash: null }])
    expect(after.audit.length).toBeGreaterThan(0)
    await expect(
      t
        .anonymous()
        .call(identityApi.login, { body: { email: company.email, password: 'correct horse battery' } }),
    ).rejects.toMatchObject({ code: 'wrong_login' })
    await expect(company.owner.call(identityApi.me)).rejects.toMatchObject({ status: 401 })
  })
})

describe('the status page and messages', () => {
  const resign = async () => {
    t.clock.advance({ seconds: 30 })
    const session = await t.anonymous().call(operatorAuthApi.operatorLogin, {
      body: { email: seller.email, password: STAFF_PASSWORD, code: totpCode(seller.secret, t.clock.now()) },
    })
    if (session.next === 'done') seller.token = session.token
  }
  const message = {
    kind: 'maintenance' as const,
    titleEn: 'Planned work',
    titleAr: 'أعمال مجدولة',
    bodyEn: 'The service pauses for a few minutes.',
    bodyAr: 'تتوقف الخدمة لدقائق.',
  }
  const save = (startsAt: string, endsAt: string, extra: { emergency?: boolean } = {}) =>
    seller.call(customersApi.saveNotice, {
      params: { id: crypto.randomUUID() },
      body: { ...message, startsAt, endsAt, ...extra },
    })

  it('keeps planned work out of service hours, and shows it to everybody until it is over', async () => {
    await resign()
    const day = addDays(today(), 3)
    await expect(save(`${day}T16:00:00Z`, `${day}T17:00:00Z`)).rejects.toMatchObject({
      code: 'work_in_service',
    })
    await expect(save(`${day}T16:00:00Z`, `${day}T17:00:00Z`, { emergency: true })).resolves.toBeDefined()
    const planned = await save(`${day}T01:00:00Z`, `${day}T02:00:00Z`)
    const company = await signUp()
    const shown = async () =>
      (await company.owner.call(subscriptionApi.accountState)).notices.map((n) => n.id)
    expect(await shown()).toContain(planned.id)
    const page = await t.anonymous().call(statusApi.status)
    expect(page.checks.every((c) => c.ok)).toBe(true)
    expect(page.notices.map((n) => n.id)).toContain(planned.id)
    await seller.call(customersApi.resolveNotice, { params: { id: planned.id } })
    expect(await shown()).not.toContain(planned.id)
  })

  it('is written by owner and support only', async () => {
    const sales = await staffWith(t, seller, 'sales')
    await expect(
      sales.call(customersApi.saveNotice, {
        params: { id: crypto.randomUUID() },
        body: { ...message, kind: 'info', startsAt: t.clock.now().toISOString() },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
