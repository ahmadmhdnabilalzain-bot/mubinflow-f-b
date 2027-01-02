import { orderingApi, subscriptionApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

describe('a server that has no cloud and no licence', () => {
  let venue: TestApp
  let company: TestCompany
  beforeAll(async () => {
    venue = await createTestApp({ nodeKind: 'venue' })
    company = await venue.company()
  })
  afterAll(() => venue.close())

  it('says so, and goes on selling', async () => {
    const state = await company.owner.call(subscriptionApi.accountState)
    expect(state).toMatchObject({ level: 'full', warnings: [{ code: 'no_licence' }] })
    await expect(
      company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } }),
    ).resolves.toBeTruthy()
  })
})
