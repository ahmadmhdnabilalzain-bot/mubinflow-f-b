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
  expect(await company.owner.call(taxApi.refundClaims)).toEqual({ openFor: [] })
  await claim('2026-12-31', true)
  await claim('2026-09-30', true)
  await claim('2026-12-31', true)
  expect(await company.owner.call(taxApi.refundClaims)).toEqual({ openFor: ['2026-09-30', '2026-12-31'] })
  await claim('2026-09-30', false)
  expect(await company.owner.call(taxApi.refundClaims)).toEqual({ openFor: ['2026-12-31'] })
  const manager = await t.person(company, 'manager')
  await expect(
    manager.call(taxApi.saveRefundClaim, { body: { periodTo: '2026-12-31', open: false } }),
  ).rejects.toMatchObject({ status: 403 })
})
