import { identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers } from '../../../test/two-servers.ts'
import { type App, buildApp } from '../../app.ts'
import { loadConfig } from '../../platform/config.ts'

const servers = await createTwoServers()
const { cloud, venue, company } = servers
let extra: App | undefined
afterAll(async () => {
  await extra?.close()
  await servers.close()
})

/** A second process of the same cloud: its database and files, and the address of the first. */
async function extraProcess(primaryUrl: string): Promise<App> {
  const { config } = cloud.app.services
  const app = await buildApp(
    loadConfig({
      NODE_ENV: 'test',
      MF_DATABASE_URL: config.databaseUrl,
      MF_DATA_DIR: config.dataDir,
      MF_PRIMARY_URL: primaryUrl,
      MF_LOG_LEVEL: 'silent',
      MF_SCRYPT_COST: String(config.scryptCost),
    }),
    { clock: cloud.clock },
  )
  await app.startBackground()
  return app
}

it('hands work for a venue to the process that holds its line, and does the rest itself', async () => {
  const who = { email: 'waiter@many.example.com', password: 'correct horse battery' }
  await company.owner.call(identityApi.createUser, {
    body: { name: 'Youssef', ...who, roles: [{ branchId: null, builtinRole: 'waiter', roleId: null }] },
  })
  await servers.connect()
  await servers.settled()
  const address = cloud.app.http.server.address()
  if (!address || typeof address === 'string') throw new Error('The cloud is not listening')
  extra = await extraProcess(`http://127.0.0.1:${address.port}`)
  const login = await new Client(extra).call(identityApi.login, { body: who })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  const waiter = new Client(extra, { token: login.token, branchId: company.branchId })
  const open = () => waiter.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
  const ordersOf = (t: typeof cloud) =>
    t.as(company, ({ tx }) => tx.selectFrom('ordering.guestOrder').select('id').execute())

  const inVenue = await open()
  // Made by the venue itself, not by the cloud on its behalf.
  expect((await ordersOf(venue)).map((o) => o.id)).toContain(inVenue.id)
  const seen = await waiter.call(orderingApi.order, { params: { id: inVenue.id } })
  expect(seen.number).toBe(inVenue.number)

  await servers.unplug()
  await expect(open()).rejects.toMatchObject({ code: 'venue_offline' })
})
