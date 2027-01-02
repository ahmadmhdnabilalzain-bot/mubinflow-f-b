import { identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTwoServers, sell } from '../test/two-servers.ts'
import { afterRestore } from './restored.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** A branch without a server of its own. */
let mall = ''
beforeAll(async () => {
  servers = await createTwoServers()
  const { cloud, company } = servers
  const { id } = await company.owner.call(identityApi.createBranch, {
    body: { name: 'Mall', emirate: 'DXB', venueTypes: ['cafe'] },
  })
  mall = id
  await sell(cloud, { ...company, branchId: mall }, 1_000)
  await servers.connect()
}, 30_000)
afterAll(() => servers.close())

describe('after a backup was put back', () => {
  const sellInMall = async () =>
    (await sell(servers.cloud, { ...servers.company, branchId: mall }, 1_000)).number

  it('never gives out an invoice number again, also when the same backup is put back twice', async () => {
    const { cloud } = servers
    const { config } = cloud.app.services
    const at = (iso: string) => ({ clock: { now: () => new Date(iso) } })
    expect(await sellInMall()).toMatch(/^B\d-000002$/)
    await afterRestore(config, at('2027-01-31T22:05:00Z'))
    expect(await sellInMall()).toMatch(/^B\dR2701312205-\d{6}$/)
    await afterRestore(config, at('2027-02-01T06:10:00Z'))
    expect(await sellInMall()).toMatch(/^B\dR2702010610-\d{6}$/)
  })

  it('leaves the numbers of a venue server alone and names the venue', async () => {
    const { cloud, venue, company } = servers
    const before = (await sell(venue, company, 1_000)).number.split('-')[0]
    const venues = await afterRestore(cloud.app.services.config)
    expect(venues).toHaveLength(1)
    await servers.settled()
    expect((await sell(venue, company, 1_000)).number.split('-')[0]).toBe(before)
  })

  it('refuses on a server that works together with a cloud', async () => {
    await expect(afterRestore(servers.venue.app.services.config)).rejects.toThrow('Connect it again')
  })
})
