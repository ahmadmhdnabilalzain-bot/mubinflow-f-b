import { setupApi, VENUE_TYPES } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

// A store room sells nothing and has no starter menu.
it.each(VENUE_TYPES.filter((type) => type !== 'store'))(
  'the starter menu of a %s can be published as it comes, sizes and words in both languages',
  async (type) => {
    const company = await t.company({
      venueTypes: [type],
      alcoholLicensed: type !== 'cafe',
      shishaLicensed: true,
    })
    await company.owner.call(setupApi.takeSample)
    await expect(company.owner.call(setupApi.publishSample)).resolves.toBeDefined()
  },
  60_000,
)
