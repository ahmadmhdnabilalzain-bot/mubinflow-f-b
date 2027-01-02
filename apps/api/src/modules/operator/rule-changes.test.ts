import { customersApi, subscriptionApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { operatorOwner } from '../../../test/operator-fixture.ts'
import { concerns } from './domain/rule-change.ts'

/** "A rule changed" (E92): written once by the seller, read and confirmed by each branch it concerns. */

describe('whom a rule concerns', () => {
  const branch = { emirate: 'DXB', venueTypes: ['restaurant', 'cafe'] }
  it('goes by emirate and kind, and an empty list means all', () => {
    expect(concerns({ emirates: [], venueTypes: [] }, branch)).toBe(true)
    expect(concerns({ emirates: ['DXB'], venueTypes: ['cafe'] }, branch)).toBe(true)
    expect(concerns({ emirates: ['AUH'], venueTypes: [] }, branch)).toBe(false)
    expect(concerns({ emirates: [], venueTypes: ['bar'] }, branch)).toBe(false)
  })
})

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const note = (over: Record<string, unknown> = {}) => ({
  titleEn: 'A new fee',
  titleAr: 'رسم جديد',
  bodyEn: 'What changes.',
  bodyAr: 'ما يتغير.',
  sourceUrl: 'https://example.gov.ae/rule',
  sourceDate: '2027-01-01',
  startsOn: '2027-02-01',
  areas: ['charges' as const],
  ...over,
})

describe('a changed rule', () => {
  it('reaches the branches it concerns, is confirmed by name, and is read again when changed', async () => {
    const seller = await operatorOwner(t)
    const company = await t.company()
    const id = newId()
    await expect(
      seller.call(customersApi.saveRule, { params: { id }, body: note({ sourceUrl: 'a friend said' }) }),
    ).rejects.toMatchObject({ code: 'rule_source' })
    await seller.call(customersApi.saveRule, { params: { id }, body: note() })
    await seller.call(customersApi.saveRule, { params: { id: newId() }, body: note({ emirates: ['FUJ'] }) })
    const mine = await company.owner.call(subscriptionApi.rulesForMe)
    expect(mine.map((r) => r.id)).toEqual([id])
    expect(mine[0]?.branches).toMatchObject([{ readAt: null }])
    const confirm = () =>
      company.owner.call(subscriptionApi.confirmRule, {
        params: { id },
        body: { branchId: company.branchId },
      })
    await confirm()
    await confirm()
    expect((await company.owner.call(subscriptionApi.rulesForMe))[0]?.branches[0]?.readBy).toBeTruthy()
    expect((await seller.call(customersApi.rules)).find((r) => r.id === id)?.readBy).toBe(1)
    await seller.call(customersApi.saveRule, { params: { id }, body: note({ bodyEn: 'Something else.' }) })
    expect((await company.owner.call(subscriptionApi.rulesForMe))[0]?.branches[0]?.readAt).toBeNull()
    await seller.call(customersApi.withdrawRule, { params: { id } })
    expect(await company.owner.call(subscriptionApi.rulesForMe)).toEqual([])
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(subscriptionApi.rulesForMe)).rejects.toMatchObject({ status: 403 })
  })
})
