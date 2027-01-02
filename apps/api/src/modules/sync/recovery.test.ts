import { catalogApi, identityApi, syncApi } from '@mubinflow/contracts'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ADMIN_URL } from '../../../test/connection.ts'
import {
  createTwoServers,
  everything,
  invoiceNumbers,
  linkOf,
  sell,
  until,
} from '../../../test/two-servers.ts'
import { afterRestore } from '../../restored.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>

const databaseOf = () => new URL(servers.cloud.app.services.config.databaseUrl).pathname.slice(1)

/** A backup of the cloud: a copy of its database, taken while nobody is connected to it. */
async function admin<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: ADMIN_URL('postgres') })
  await client.connect()
  try {
    return await work(client)
  } finally {
    await client.end()
  }
}
const cut = (client: pg.Client, name: string) =>
  client.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = $1', [name])

/** Copies one database to another. The pool of the running server reconnects by itself. */
async function copyDatabase(from: string, to: string) {
  await admin(async (client) => {
    for (let i = 0; ; i++) {
      await cut(client, from)
      await cut(client, to)
      try {
        await client.query(`drop database if exists ${to} with (force)`)
        await client.query(`create database ${to} template ${from}`)
        return
      } catch (error) {
        if (i > 50) throw error
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
  })
}

const backup = () => copyDatabase(databaseOf(), `${databaseOf()}_bak`)
/** Puts the backup back, as restore.sh does, and runs the step after it. */
async function restore({ sayso = true } = {}) {
  await servers.unplug()
  await copyDatabase(`${databaseOf()}_bak`, databaseOf())
  if (sayso) await afterRestore(servers.cloud.app.services.config)
  servers.cable.plugIn()
}

beforeAll(async () => {
  servers = await createTwoServers()
  await servers.connect()
}, 60_000)
afterAll(async () => {
  const name = databaseOf()
  await servers.close()
  await admin((client) => client.query(`drop database if exists ${name}_bak with (force)`))
})

const menuItems = async (of: 'cloud' | 'venue') =>
  (await servers[of].as(servers.company, (ctx) => ctx.tx.selectFrom('catalog.item').select('name').execute()))
    .map((i) => i.name)
    .sort()

async function addMenu(name: string) {
  const { cloud, company } = servers
  const brand = await cloud.as(company, (ctx) =>
    ctx.tx.selectFrom('identity.brand').select('id').executeTakeFirstOrThrow(),
  )
  await company.owner.call(catalogApi.createMenu, {
    body: { brandId: brand.id, name, nameAr: null, channels: [], branchIds: null, schedule: null },
  })
}
const menus = async (t: (typeof servers)['cloud']) =>
  (await t.as(servers.company, (ctx) => ctx.tx.selectFrom('catalog.menu').select('name').execute())).map(
    (m) => m.name,
  )

describe('restoring the cloud while a venue is live', () => {
  it('loses nothing the venue has: sales, changes made in both places and new records', async () => {
    const { cloud, venue, company } = servers
    await sell(venue, company, 1_000)
    await servers.settled()
    await backup()

    const note = () =>
      venue.as({ companyId: company.companyId }, (ctx) => ctx.audit('test.note_of_no_branch'))
    // After the backup: sales in the venue, one of them reaching the cloud, and a category made in the cloud.
    await sell(venue, company, 2_000)
    await note()
    await sell(venue, company, 3_000)
    await addMenu('After the backup')
    // "Settled" speaks of what the venue sends. What it receives has to be waited for.
    await until(
      'the menu in the venue',
      async () => (await menus(venue)).includes('After the backup'),
      30_000,
    )
    await servers.settled()
    const sold = await invoiceNumbers(venue, company)
    expect(sold).toHaveLength(3)

    // The cloud can only get back what the venue had received before the backup was put back.
    await until('the menu in the venue', async () => (await menus(venue)).includes('After the backup'))
    await restore()
    await until(
      'the cloud to have every sale again',
      async () => (await invoiceNumbers(cloud, company)).length === 3,
    )
    expect(await invoiceNumbers(cloud, company)).toEqual(sold)
    await servers.settled()
    const notes = await cloud.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.audit')
        .select('id')
        .where('action', '=', 'test.note_of_no_branch')
        .execute(),
    )
    expect(notes).toHaveLength(1)
    expect(await menus(cloud)).toContain('After the backup')
    expect(await menuItems('cloud')).toEqual(await menuItems('venue'))

    // Both are in step and stay so: what follows travels as before.
    const next = await sell(venue, company, 4_000)
    await servers.settled()
    await until('the new sale in the cloud', async () =>
      (await invoiceNumbers(cloud, company)).includes(next.number),
    )
    await addMenu('Later')
    // The cloud's database was swapped under the running server, so its nudge to the venue can get lost. The venue looks
    // by itself every 15 seconds: waiting exactly that long would leave it to chance.
    await until('the menu in the venue', async () => (await menus(venue)).includes('Later'), 30_000)
    await servers.settled()
    expect(await everything(cloud, company)).toMatchObject({
      'tax.invoice': (await everything(venue, company))['tax.invoice'],
    })
    const waiting = await cloud.as(company, (ctx) =>
      ctx.tx.selectFrom('platform.syncWaiting').select('id').execute(),
    )
    expect(waiting).toEqual([])
  }, 60_000)

  it('notices by itself when the step after restoring was forgotten', async () => {
    const { cloud, venue, company } = servers
    await backup()
    await sell(venue, company, 5_000)
    await servers.settled()
    const sold = await invoiceNumbers(venue, company)

    await restore({ sayso: false })
    await until(
      'the sale back in the cloud',
      async () => (await invoiceNumbers(cloud, company)).length === sold.length,
    )
    expect((await linkOf(venue)).state).toBe('live')
  }, 60_000)

  it('lets a venue the restored cloud no longer knows connect again, without losing a sale', async () => {
    const { cloud, venue, company } = servers
    // A backup from before the venue got its token: as if it had been connected after the backup was made.
    await cloud.as(company, (ctx) =>
      ctx.tx
        .updateTable('platform.syncPeer')
        .set({ tokenHash: 'forgotten' })
        .where('kind', '=', 'venue')
        .execute(),
    )
    await until('the venue to notice', async () => (await linkOf(venue)).forgotten === true, 30_000)
    await sell(venue, company, 6_000)
    const sold = await invoiceNumbers(venue, company)
    expect((await linkOf(venue)).canLink).toBe(true)
    await company.owner.call(syncApi.takeBack, {
      params: { branchId: company.branchId },
      body: { force: true },
    })
    const { code } = await company.owner.call(syncApi.connectVenue, {
      params: { branchId: company.branchId },
      body: { name: 'Same computer' },
    })
    await venue.anonymous().call(syncApi.linkToCloud, { body: { cloudUrl: servers.cable.url, code } })
    await until(
      'every sale in the cloud',
      async () => (await invoiceNumbers(cloud, company)).length === sold.length,
      30_000,
    )
    await until(
      'the branch back with the venue',
      async () => {
        const me = await company.owner.call(identityApi.me)
        return me.branches[0]?.runMode === 'venue'
      },
      30_000,
    )
    await servers.settled()
    expect(await invoiceNumbers(cloud, company)).toEqual(sold)
  }, 90_000)
})
