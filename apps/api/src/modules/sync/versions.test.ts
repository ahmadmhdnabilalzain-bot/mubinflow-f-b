import { catalogApi, PullPage, syncApi, ToVenue } from '@mubinflow/contracts'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ADMIN_URL } from '../../../test/connection.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { readMigrations } from '../../platform/migrate.ts'

/**
 * The cloud is updated first, and a venue only at night when nobody sells there. Until then a newer cloud and an older
 * venue must understand each other. This plays a cloud whose database has already grown.
 */
let servers: Awaited<ReturnType<typeof createTwoServers>>

async function grow(statements: string) {
  const name = new URL(servers.cloud.app.services.config.databaseUrl).pathname.slice(1)
  const client = new pg.Client({ connectionString: ADMIN_URL(name) })
  await client.connect()
  try {
    await client.query(statements)
  } finally {
    await client.end()
  }
}

const menuId = async () => {
  const { cloud, company } = servers
  const brand = await cloud.as(company, (ctx) =>
    ctx.tx.selectFrom('identity.brand').select('id').executeTakeFirstOrThrow(),
  )
  const { id } = await company.owner.call(catalogApi.createMenu, {
    body: { brandId: brand.id, name: 'Lunch', nameAr: null, channels: [], branchIds: null, schedule: null },
  })
  return id
}

beforeAll(async () => {
  servers = await createTwoServers()
  await servers.connect()
  await grow(`
    alter table catalog.menu add column added_later text not null default 'unset';
    create table catalog.thing_of_tomorrow (id uuid primary key, company_id uuid not null);
    select platform.register_table('catalog.thing_of_tomorrow', 'both');`)
}, 60_000)
afterAll(() => servers.close())

describe('a newer cloud and an older venue', () => {
  it('go on syncing when the cloud has a column and a table the venue does not know', async () => {
    const { cloud, venue, company } = servers
    const id = await menuId()
    await cloud.as(company, async (ctx) => {
      await ctx.tx
        .updateTable('catalog.menu')
        .set({ addedLater: 'kept' } as never)
        .where('id', '=', id)
        .execute()
      await ctx.tx
        .insertInto('catalog.thingOfTomorrow' as never)
        .values({ id: crypto.randomUUID(), companyId: company.companyId } as never)
        .execute()
    })
    await until('the menu in the venue', async () => {
      const row = await venue.as(company, (ctx) =>
        ctx.tx.selectFrom('catalog.menu').select('name').where('id', '=', id).executeTakeFirst(),
      )
      return row?.name === 'Lunch'
    })
    await servers.settled()

    // The older venue changes the record. What only the cloud knows stays.
    await venue.as(company, (ctx) =>
      ctx.tx.updateTable('catalog.menu').set({ name: 'Brunch' }).where('id', '=', id).execute(),
    )
    await until('the change in the cloud', async () => {
      const row = await cloud.as(company, (ctx) =>
        ctx.tx.selectFrom('catalog.menu').selectAll().where('id', '=', id).executeTakeFirstOrThrow(),
      )
      return row.name === 'Brunch' && (row as unknown as { addedLater: string }).addedLater === 'kept'
    })
    const waiting = await venue.as(company, (ctx) =>
      ctx.tx.selectFrom('platform.syncWaiting').select('error').execute(),
    )
    expect(waiting).toEqual([])
    expect((await company.owner.call(syncApi.listServers))[0]?.lastError).toBeNull()
  })

  it('ignore words in a message they do not know', () => {
    const page = PullPage.parse({ changes: [], position: 1, more: false, state: 'live', later: true })
    expect(page).not.toHaveProperty('later')
    expect(ToVenue.safeParse({ t: 'changes', later: 1 }).success).toBe(true)
  })

  it('only get columns that an older server can leave out', () => {
    const strict = readMigrations().flatMap(({ name, text }) =>
      text
        .replace(/--[^\n]*/g, '')
        .split(';')
        .filter((statement) => /alter table/i.test(statement))
        .flatMap((statement) => statement.split(/,(?=\s*add )/i))
        .filter(
          (part) => /add column/i.test(part) && /not null/i.test(part) && !/default|generated/i.test(part),
        )
        .map((part) => `${name}: ${part.trim()}`),
    )
    expect(strict).toEqual([])
  })
})
