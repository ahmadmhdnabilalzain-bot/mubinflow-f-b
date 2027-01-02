import { privacyApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { remindBreachNotice } from './application/records.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const breach = { foundOn: '2027-01-01', what: 'A lost tablet', dataAffected: 'Bookings' }

it('requires the UAE for the data unless said otherwise, and says where the server is', async () => {
  const company = await t.company()
  const records = await company.owner.call(privacyApi.records)
  expect(records).toMatchObject({ settings: { dataRegion: 'AE' }, serverRegion: null, regimes: [] })
  await company.owner.call(privacyApi.saveBreach, { params: { id: newId() }, body: breach })
  expect((await company.owner.call(privacyApi.records)).breaches[0]?.authorityDueOn).toBeNull()
})

it('gives a venue in ADGM 72 hours to tell of a breach, and says when the time is up', async () => {
  const company = await t.company({ emirate: 'AUH', zone: 'adgm' })
  await company.owner.call(privacyApi.saveBreach, { params: { id: newId() }, body: breach })
  const records = await company.owner.call(privacyApi.records)
  expect(records.regimes).toMatchObject([{ regime: 'adgm' }])
  expect(records.breaches).toMatchObject([{ authorityDueOn: '2027-01-04' }])
  const notices = () =>
    t.as(company, async (ctx) =>
      (
        await ctx.tx
          .selectFrom('platform.notification')
          .select('kind')
          .where('kind', 'like', 'guests.breach%')
          .orderBy('kind')
          .execute()
      ).map((n) => n.kind),
    )
  await t.as(company, remindBreachNotice)
  expect(await notices()).toEqual(['guests.breach_due'])
  t.clock.set('2027-01-05T09:00:00+04:00')
  await t.as(company, remindBreachNotice)
  expect(await notices()).toEqual(['guests.breach_due', 'guests.breach_late'])
})
