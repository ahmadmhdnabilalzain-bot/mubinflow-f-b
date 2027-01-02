import { catalogApi, channelsApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { deliver, margherita, orderMessage, registerForVat, seedApp } from '../../../test/channels-fixture.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { Client } from '../../platform/local-client.ts'

/** The apps can only call the cloud. The kitchen is in the venue. */

let servers: Awaited<ReturnType<typeof createTwoServers>>
let app: { id: string; secret: string }

beforeAll(async () => {
  servers = await createTwoServers()
  const { company } = servers
  await registerForVat(company)
  app = await seedApp(company)
  await servers.connect()
})
afterAll(() => servers.close())

const onVenue = () => ({ ...servers.company })
const venueQueue = () => venueOwner.call(channelsApi.queue)
let venueOwner: Client

const cloudSent = () =>
  servers.cloud.as(servers.company, (ctx) =>
    ctx.tx
      .selectFrom('channels.reply')
      .select(['kind', 'content'])
      .where('sentAt', 'is not', null)
      .orderBy('queuedAt')
      .orderBy('id')
      .execute(),
  )
const send = (ref: string) =>
  deliver(servers.cloud, app, orderMessage(servers.cloud.clock.now(), ref, [margherita(servers.menu)]))
const count = (t: typeof servers.venue, table: 'ordering.guestOrder' | 'tax.invoice') =>
  t.as(onVenue(), async (ctx) => (await ctx.tx.selectFrom(table).select('id').execute()).length)

describe('delivery apps with a server in the venue', () => {
  it('brings an order to the venue’s kitchen and the answers back to the app', async () => {
    const { venue, cloud, company } = servers
    const login = await venue.anonymous().call(identityApi.login, {
      body: { email: 'owner1@example.com', password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    venueOwner = new Client(venue.app, {
      token: login.token,
      branchId: company.branchId,
      companyId: company.companyId,
    })

    expect(await send('V1')).toBe(200)
    // The cloud only passes it on.
    expect(await count(cloud, 'ordering.guestOrder')).toBe(0)
    await until('the order to reach the venue', async () => (await venueQueue()).waiting.length === 1)
    const [waiting] = (await venueQueue()).waiting
    // A manager on their phone, through the cloud, answers too: the request is passed on to the venue.
    await company.owner.call(channelsApi.accept, { params: { id: waiting?.id ?? '' } })
    venue.clock.advance({ minutes: 12 })
    await venueOwner.call(channelsApi.ready, { params: { id: waiting?.id ?? '' } })
    await until(
      'the app to hear of it',
      async () => (await cloudSent()).map((r) => r.kind).join() === 'accept,ready',
    )
    await servers.settled()
    expect(await count(venue, 'tax.invoice')).toBe(1)
    await until('the cloud to have the invoice', async () => (await count(cloud, 'tax.invoice')) === 1)
    expect((await company.owner.call(channelsApi.queue)).active.map((o) => o.state)).toEqual(['ready'])
  })

  it('tells the apps what the venue sold out', async () => {
    await venueOwner.call(catalogApi.setAvailability, {
      body: { itemId: servers.menu.items.latte, action: 'sold_out', for: 'today' },
    })
    await until('the app to hear it is sold out', async () =>
      (await cloudSent()).some(
        (r) => r.kind === 'availability' && JSON.stringify(r.content).includes(servers.menu.items.latte),
      ),
    )
  })

  it('refuses new orders and closes the store while the venue cannot be reached, and never cooks them later', async () => {
    const { venue, cloud, company } = servers
    await servers.unplug()
    cloud.clock.advance({ minutes: 2 })
    await cloud.app.worker.runDueSchedules()
    expect(await send('V2')).toBe(200)
    await until('the app to be told', async () => {
      const kinds = (await cloudSent()).map(
        (r) => `${r.kind}:${(r.content as { state?: string }).state ?? ''}`,
      )
      return kinds.includes('store:closed') && kinds.includes('reject:')
    })
    expect((await company.owner.call(channelsApi.queue)).cutOff).toBe(true)
    // At the till it can still be typed in from the app's tablet.
    await venueOwner.call(channelsApi.typeOrder, {
      body: { appId: app.id, code: 'TAB-9', lines: [{ menuItemId: servers.menu.items.margherita, qty: 1 }] },
    })
    const before = await count(venue, 'ordering.guestOrder')

    servers.cable.plugIn()
    await servers.settled()
    await until('the refused order to show at the venue', async () =>
      (await venueQueue()).recent.some((o) => o.code === 'V2' && o.state === 'rejected'),
    )
    expect(await count(venue, 'ordering.guestOrder')).toBe(before)
    await until('the store to open again', async () => {
      await cloud.app.worker.runDueSchedules()
      cloud.clock.advance({ seconds: 5 })
      const last = (await cloudSent()).filter((r) => r.kind === 'store').at(-1)
      return (last?.content as { state?: string } | undefined)?.state === 'open'
    })
  })
})
