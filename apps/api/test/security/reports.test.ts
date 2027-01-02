import { insightsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../harness.ts'

/** A typed date must not set the server counting for ever. */

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const report = (from: string, to: string, compare: 'none' | 'holiday' = 'none') =>
  company.owner.call(insightsApi.report, { params: { report: 'days' }, query: { from, to, compare } })

describe('a report', () => {
  it('is asked for dates that can be, and for not more than three years of them', async () => {
    await expect(report('9999-12-31', '9999-12-31')).rejects.toMatchObject({ status: 422 })
    await expect(report('0001-01-01', '2027-01-01', 'holiday')).rejects.toMatchObject({ status: 422 })
    await expect(report('2000-01-01', '2027-01-01')).rejects.toMatchObject({ code: 'report_too_long' })
    await report('2026-12-01', '2027-01-01')
  }, 20_000)
})
