import { ledgerApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** The VAT page opens on the period the company files, not on a calendar quarter. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('offers the month that ended to a company that files every month, set on either page', async () => {
  const { owner } = await t.company()
  // The test clock stands on 1 January 2027.
  expect(await owner.call(taxApi.vatPeriod)).toEqual({
    months: 3,
    firstMonth: 1,
    from: '2026-10-01',
    to: '2026-12-31',
  })
  await owner.call(ledgerApi.saveSettings, {
    body: { minimumCashFils: 5_000, vatPeriodMonths: 1, vatFirstMonth: 1 },
  })
  expect(await owner.call(taxApi.vatPeriod)).toMatchObject({
    months: 1,
    from: '2026-12-01',
    to: '2026-12-31',
  })

  await owner.call(taxApi.saveVatPeriod, { body: { months: 3, firstMonth: 2 } })
  expect(await owner.call(taxApi.vatPeriod)).toMatchObject({ from: '2026-08-01', to: '2026-10-31' })
  // The rest of the money settings stay as they were.
  expect(await owner.call(ledgerApi.settings)).toMatchObject({ minimumCashFils: 5_000, vatFirstMonth: 2 })
})
