import { guestOrderingApi as api } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'

/** A guest who is not happy tells the manager, quietly, while still at the table. */

let t: TestApp
let company: TestCompany
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter')
  manager = await t.person(company, 'manager')
})
afterAll(() => t.close())

const notices = () =>
  t.as(company, (ctx) =>
    ctx.tx
      .selectFrom('platform.notification')
      .select(['kind', 'permission', 'severity', 'params'])
      .where('kind', '=', 'ordering.guest_unhappy')
      .execute(),
  )

describe('a quiet tap for the manager', () => {
  it('reaches those who look after unhappy guests, and nobody else on the floor', async () => {
    const guest = await phoneAt(t, company, tables.T1 ?? '')
    expect((await guest.call(api.state)).callManager).toBe(true)
    await guest.call(api.call, { body: { kind: 'manager' } })
    await guest.call(api.call, { body: { kind: 'manager' } })

    // Twice is one call, and one message.
    expect(await notices()).toEqual([
      expect.objectContaining({
        permission: 'ordering.answer_unhappy',
        severity: 'warning',
        params: expect.objectContaining({ table: 'T1' }),
      }),
    ])
    const seen = (await manager.call(api.desk)).calls
    expect(seen).toMatchObject([{ kind: 'manager', tableName: 'T1' }])
    expect((await company.owner.call(api.desk)).calls).toHaveLength(1)
    // The waiter may be what the guest is unhappy about.
    expect((await waiter.call(api.desk)).calls).toEqual([])

    const id = seen[0]?.id ?? ''
    await expect(waiter.call(api.answerCall, { params: { id } })).rejects.toMatchObject({ status: 404 })
    await manager.call(api.answerCall, { params: { id } })
    expect((await manager.call(api.desk)).calls).toEqual([])
  })

  it('leaves an ordinary call with the waiters', async () => {
    const guest = await phoneAt(t, company, tables.T2 ?? '')
    await guest.call(api.call, { body: { kind: 'waiter' } })
    const calls = (await waiter.call(api.desk)).calls
    expect(calls).toMatchObject([{ kind: 'waiter', tableName: 'T2' }])
    await waiter.call(api.answerCall, { params: { id: calls[0]?.id ?? '' } })
  })

  it('is not offered where the owner switched it off', async () => {
    const { todayCode: _, ...settings } = await company.owner.call(api.getSettings)
    await company.owner.call(api.saveSettings, { body: { ...settings, callManager: false } })
    const guest = await phoneAt(t, company, tables.T3 ?? tables.T1 ?? '')
    expect((await guest.call(api.state)).callManager).toBe(false)
    await expect(guest.call(api.call, { body: { kind: 'manager' } })).rejects.toMatchObject({
      code: 'no_calls',
    })
    await company.owner.call(api.saveSettings, { body: { ...settings, callManager: true } })
  })
})
