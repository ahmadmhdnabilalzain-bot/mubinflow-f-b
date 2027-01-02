import { complianceApi as api } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/** What a machine has cost and how often it stood still, and whether to keep paying for it. */
let t: TestApp
let company: TestCompany
const machine = crypto.randomUUID()
const save = (extra: object = {}) =>
  company.owner.call(api.saveEquipment, {
    params: { id: machine },
    body: {
      kind: 'other',
      name: 'Coffee machine',
      boughtOn: '2019-03-10',
      newPriceFils: 2_000_000,
      lifeYears: 7,
      ...extra,
    },
  })
const event = (onDate: string, kind: 'repair' | 'service', costFils?: number, daysOut?: number) =>
  company.owner.call(api.addEquipmentEvent, {
    params: { id: machine },
    body: { kind, onDate, costFils, daysOut },
  })
const one = async () =>
  (await company.owner.call(api.equipment)).find((e) => e.id === machine) ?? expect.fail('no machine')

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await save()
})
afterAll(() => t.close())

describe('repair or replace', () => {
  it('watches an old machine that has given no trouble', async () => {
    expect(await one()).toMatchObject({ repairs: 0, advice: 'watch', reasons: ['old'] })
  })

  it('counts only the repairs of the last year, and says replace when an old one keeps breaking', async () => {
    // More than a year ago: history, not a reason today.
    await event('2025-11-01', 'repair', 900_000, 30)
    await event('2026-05-01', 'repair', 150_000, 3)
    await event('2026-07-01', 'service', 40_000)
    expect(await one()).toMatchObject({
      repairs: 1,
      repairCostFils: 150_000,
      daysOut: 3,
      advice: 'watch',
    })
    await event('2026-12-20', 'repair', 200_000, 5)
    expect(await one()).toMatchObject({
      repairs: 2,
      repairCostFils: 350_000,
      daysOut: 8,
      advice: 'replace',
      reasons: ['often', 'days_out', 'old'],
    })
    const detail = await company.owner.call(api.equipmentDetail, { params: { id: machine }, query: {} })
    expect(detail.events[0]).toMatchObject({ costFils: 200_000, daysOut: 5 })
  })

  it('refuses a purchase date to come, and a cook', async () => {
    await expect(save({ boughtOn: '2027-02-01' })).rejects.toMatchObject({ code: 'date_in_future' })
    const cook = await t.person(company, 'kitchen')
    await expect(cook.call(api.equipment)).rejects.toMatchObject({ code: 'forbidden' })
  })
})
