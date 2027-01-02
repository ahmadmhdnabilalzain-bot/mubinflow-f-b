import { complianceApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('adds up sorted waste by fraction for a period, and takes a wrong weight back with a reason', async () => {
  const company = await t.company()
  const add = (fraction: 'food' | 'glass', qtyMilli: number, more: object = {}) =>
    company.owner.call(complianceApi.addSortedWaste, {
      body: { weighedOn: '2027-01-01', fraction, qtyMilli, ...more },
    })
  await add('food', 12_000_000)
  await add('food', 3_500_000)
  await add('glass', 2_000_000, { collector: 'Green Co' })
  await expect(add('food', -3_500_000)).rejects.toMatchObject({ status: 422 })
  await add('food', -3_500_000, { note: 'Typed twice' })
  const report = await company.owner.call(complianceApi.sortedWaste, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  expect(report.totals).toEqual([
    { fraction: 'food', qtyMilli: 12_000_000 },
    { fraction: 'glass', qtyMilli: 2_000_000 },
  ])
  expect(report.entries).toHaveLength(4)
  const next = await company.owner.call(complianceApi.sortedWaste, {
    query: { from: '2027-02-01', to: '2027-02-28' },
  })
  expect(next.totals).toEqual([])
})
