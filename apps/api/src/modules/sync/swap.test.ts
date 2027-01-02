import { identityApi, syncApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { createTwoServers, invoiceNumbers, linkOf, sell, until } from '../../../test/two-servers.ts'

/** The computer in the venue dies on a busy evening and another one takes its place. */
let servers: Awaited<ReturnType<typeof createTwoServers>>
let replacement: TestApp

beforeAll(async () => {
  servers = await createTwoServers()
  await servers.connect()
  replacement = await createTestApp({ nodeKind: 'venue' })
  await replacement.app.startBackground()
}, 60_000)
afterAll(async () => {
  await replacement.close()
  await servers.close()
})

describe('swapping a dead venue server for a new one', () => {
  it('takes two steps in the cloud and one code on the new computer, and no number is used twice', async () => {
    const { cloud, venue, company, cable } = servers
    await sell(venue, company, 1_000)
    await servers.settled()
    // It dies. Nothing more comes from it.
    cable.unplug()
    await until('the cloud to notice', async () =>
      (await company.owner.call(syncApi.listServers)).every((s) => !s.online),
    )

    await company.owner.call(syncApi.takeBack, {
      params: { branchId: company.branchId },
      body: { force: true },
    })
    const { code } = await company.owner.call(syncApi.connectVenue, {
      params: { branchId: company.branchId },
      body: { name: 'New computer' },
    })
    cable.plugIn()
    await replacement.anonymous().call(syncApi.linkToCloud, { body: { cloudUrl: cable.url, code } })
    await until(
      'the new one to be in charge',
      async () => (await linkOf(replacement)).state === 'live',
      30_000,
    )

    const me = await company.owner.call(identityApi.me)
    expect(me.branches[0]?.runMode).toBe('venue')
    expect(await invoiceNumbers(replacement, company)).toHaveLength(1)
    await sell(replacement, company, 2_000)
    await until('the sale in the cloud', async () => (await invoiceNumbers(cloud, company)).length === 2)
    const numbers = await invoiceNumbers(cloud, company)
    expect(new Set(numbers).size).toBe(2)
  }, 60_000)
})
