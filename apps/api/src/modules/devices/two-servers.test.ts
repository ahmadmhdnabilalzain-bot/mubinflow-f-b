import { devicesApi, identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type FakePrinter, fakePrinter } from '../../../../bridge/test/fake-printer.ts'
import { addPrinter, route, startBridge } from '../../../test/devices-fixture.ts'
import { seedTables } from '../../../test/floor-fixture.ts'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
let till: Client
let bridge: Awaited<ReturnType<typeof startBridge>>
let kitchen: FakePrinter
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  servers = await createTwoServers()
  const { company } = servers
  tables = await seedTables(servers.cloud, company)
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  till = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
  await servers.venue.app.http.listen({ port: 0, host: '127.0.0.1' })
  kitchen = await fakePrinter()
}, 30_000)
afterAll(async () => {
  kitchen.close()
  bridge.close()
  await servers.close()
})

describe('a venue without internet', () => {
  it('prints from its own server, and the cloud can see what was set up and printed', async () => {
    const { company, menu } = servers
    await servers.unplug()
    // Set up in the venue, without the cloud.
    bridge = await startBridge(servers.venue.app, till, company.branchId)
    await addPrinter(till, 'Kitchen', kitchen.address, { routes: [route('kitchen')] })
    const order = await till.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1] },
    })
    await till.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
    })
    await servers.venue.drainEvents()
    await bridge.work()
    expect(kitchen.pages).toHaveLength(1)

    servers.cable.plugIn()
    await until('the cloud to hear about it', async () => {
      const there = await company.owner.call(devicesApi.hardware)
      const jobs = await company.owner.call(devicesApi.jobs, { query: { show: 'recent' } })
      return there.peripherals.length === 1 && jobs.some((j) => j.state === 'done')
    })
    // The events of the venue stay in the venue: nothing is printed a second time.
    await servers.cloud.drainEvents()
    await bridge.work()
    expect(kitchen.pages).toHaveLength(1)
    const jobs = await company.owner.call(devicesApi.jobs, { query: { show: 'recent' } })
    expect(jobs).toHaveLength(1)
  }, 60_000)
})
