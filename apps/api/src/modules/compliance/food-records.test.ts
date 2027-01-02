import { complianceApi, type LogInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { setUpCompliance } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function fresh(branch: Parameters<TestApp['company']>[0] = {}) {
  t.clock.set('2027-01-01T11:00:00+04:00')
  const company = await t.company(branch)
  await t.drainEvents()
  await t.as(company, (ctx) => setUpCompliance(ctx, company.branchId))
  return company
}
const log = (c: TestCompany, body: LogInput) => c.owner.call(complianceApi.record, { body })
const today = (c: TestCompany) => c.owner.call(complianceApi.today)
const records = async (c: TestCompany) =>
  (await c.owner.call(complianceApi.records, { query: { from: '2027-01-01', to: '2027-01-01' } })).entries

describe('food sent out for delivery', () => {
  it('is judged hot or cold as it leaves, and needs an action when outside', async () => {
    const c = await fresh()
    const rice = { kind: 'dispatch', subject: 'Biryani', tempTenthC: 550 } as const
    await expect(log(c, rice)).rejects.toMatchObject({ code: 'storage_needed' })
    await expect(log(c, { ...rice, storage: 'hot' })).rejects.toMatchObject({
      code: 'corrective_action_needed',
    })
    expect(await log(c, { ...rice, storage: 'hot', tempTenthC: 650 })).toMatchObject({ result: 'ok' })
    await expect(
      log(c, { kind: 'dispatch', subject: 'Salad', storage: 'chilled', tempTenthC: 90 }),
    ).rejects.toMatchObject({ code: 'corrective_action_needed' })
  })
})

describe('delivery checks a day', () => {
  it('are counted against four in Dubai, and not asked for elsewhere', async () => {
    const dubai = await fresh()
    expect((await today(dubai)).receiving).toEqual({ done: 0, expected: 4 })
    await log(dubai, { kind: 'delivery', storage: 'chilled', tempTenthC: 30, subject: 'Milk' })
    expect((await today(dubai)).receiving).toEqual({ done: 1, expected: 4 })
    expect((await today(await fresh({ emirate: 'AUH' }))).receiving).toBeNull()
  })
})

describe('where a check was made', () => {
  const position = { lat: 25.2048, lng: 55.2708, accuracyM: 20 }
  const milk = { kind: 'delivery', storage: 'chilled', tempTenthC: 30, subject: 'Milk', position } as const

  it('is kept only while the branch asks for it', async () => {
    const c = await fresh()
    await log(c, milk)
    await c.owner.call(complianceApi.savePositionRule, { body: { record: true } })
    expect((await today(c)).recordPosition).toBe(true)
    t.clock.advance({ minutes: 1 })
    await log(c, milk)
    expect((await records(c)).map((e) => e.position).sort()).toEqual([null, position].sort())
  })
})
