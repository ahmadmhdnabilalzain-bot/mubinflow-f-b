import { taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('marks a VAT period as having an undecided refund claim, and takes the mark away when it is decided', async () => {
  const company = await t.company()
  const claim = (periodTo: string, open: boolean) =>
    company.owner.call(taxApi.saveRefundClaim, { body: { periodTo, open } })
  const of = (periodTo: string) => company.owner.call(taxApi.periodRecords, { query: { periodTo } })
  const decided = { claimOpen: false, keptUntil: '2031-12-31' }
  const undecided = { claimOpen: true, keptUntil: '2033-12-31' }
  expect(await of('2026-12-31')).toEqual(decided)
  expect(await claim('2026-12-31', true)).toEqual(undecided)
  await claim('2026-09-30', true)
  await claim('2026-12-31', true)
  expect(await of('2026-12-31')).toEqual(undecided)
  expect(await of('2026-09-30')).toEqual({ claimOpen: true, keptUntil: '2033-09-30' })
  await claim('2026-09-30', false)
  expect(await of('2026-09-30')).toEqual({ claimOpen: false, keptUntil: '2031-09-30' })
  expect(await of('2026-12-31')).toEqual(undecided)
  const manager = await t.person(company, 'manager')
  await expect(
    manager.call(taxApi.saveRefundClaim, { body: { periodTo: '2026-12-31', open: false } }),
  ).rejects.toMatchObject({ status: 403 })
})
