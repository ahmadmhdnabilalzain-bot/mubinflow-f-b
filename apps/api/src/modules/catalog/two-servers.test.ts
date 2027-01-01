import { catalogApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { takePortions } from './index.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The kitchen, talking to the server in the venue. */
let kitchen: Client
beforeAll(async () => {
  servers = await createTwoServers()
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  kitchen = new Client(servers.venue.app, { token: login.token, branchId: servers.company.branchId })
}, 30_000)
afterAll(() => servers.close())

const latte = () => servers.menu.items.latte
/** What a server has stored itself. The cloud's own copy, not what the venue would answer. */
const stored = (t: TestApp) =>
  t.as(servers.company, (ctx) =>
    ctx.tx
      .selectFrom('catalog.availability')
      .select(['soldOut', 'remaining'])
      .where('itemId', '=', latte())
      .executeTakeFirst(),
  )
const changes = (t: TestApp) =>
  t.as(servers.company, async (ctx) =>
    (
      await ctx.tx
        .selectFrom('platform.event')
        .select('payload')
        .where('type', '=', 'catalog.availability_changed')
        .orderBy('id')
        .execute()
    ).map((e) => (e.payload as { soldOut: boolean }).soldOut),
  )

describe('the menu with a server in the venue', () => {
  it('counts down and sells out without internet, and the cloud knows afterwards', async () => {
    await kitchen.call(catalogApi.setAvailability, {
      body: { itemId: latte(), action: 'count', remaining: 2, for: 'today' },
    })
    await servers.settled()
    expect(await stored(servers.cloud)).toEqual({ soldOut: false, remaining: 2 })

    await servers.unplug()
    const sellOne = () =>
      servers.venue.as(servers.company, (ctx) => takePortions(ctx, [{ menuItemId: latte(), qty: 1_000 }]))
    await sellOne()
    await sellOne()
    await expect(sellOne()).rejects.toMatchObject({ code: 'sold_out' })
    expect(await stored(servers.cloud)).toEqual({ soldOut: false, remaining: 2 })

    servers.cable.plugIn()
    await servers.settled()
    expect(await stored(servers.cloud)).toEqual({ soldOut: false, remaining: 0 })
  })

  it('brings a dish back once, and only from the server that runs the branch', async () => {
    const before = await changes(servers.venue)
    for (const t of [servers.cloud, servers.venue]) t.clock.advance({ hours: 20 })
    await servers.cloud.app.worker.runDueSchedules()
    expect(await stored(servers.cloud)).toEqual({ soldOut: false, remaining: 0 })
    expect(await changes(servers.cloud)).toEqual([])

    await servers.venue.app.worker.runDueSchedules()
    await servers.settled()
    expect(await stored(servers.venue)).toBeUndefined()
    expect(await stored(servers.cloud)).toBeUndefined()
    expect((await changes(servers.venue)).slice(before.length)).toEqual([false])
  })

  it('takes a price changed in the cloud while the venue was away', async () => {
    const price = async () => {
      const menu = await kitchen.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })
      return menu.items.find((i) => i.id === latte())?.priceFils
    }
    const old = (await price()) as number
    await servers.unplug()
    const item = await servers.company.owner.call(catalogApi.getItem, { params: { id: latte() } })
    await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx
        .updateTable('catalog.item')
        .set({ priceFils: old + 200 })
        .where('id', '=', item.id)
        .execute(),
    )
    expect(await price()).toBe(old)
    servers.cable.plugIn()
    await until('the venue to charge the new price', async () => (await price()) === old + 200)
  })
})
