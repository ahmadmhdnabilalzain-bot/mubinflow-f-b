import { catalogApi, identityApi, syncApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, type TestApp, type TestCompany } from '../../../test/harness.ts'
import {
  createTwoServers,
  everything,
  invoiceNumbers,
  linkOf,
  sell as sellIn,
  until,
} from '../../../test/two-servers.ts'
import { withSystem } from '../../platform/db.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
let cloud: TestApp
let venue: TestApp
let company: TestCompany
let other: TestCompany
/** The owner, signed in on the venue server itself. */
let inVenue: Client

const sell = (t: TestApp, amountFils: number) => sellIn(t, company, amountFils)
const invoices = (t: TestApp) => invoiceNumbers(t, company)
const rename = (t: TestApp, itemId: string, name: string) =>
  t.as(company, (ctx) => ctx.tx.updateTable('catalog.item').set({ name }).where('id', '=', itemId).execute())
const nameOf = (t: TestApp, itemId: string) =>
  t
    .as(company, (ctx) =>
      ctx.tx.selectFrom('catalog.item').select('name').where('id', '=', itemId).executeTakeFirst(),
    )
    .then((row) => row?.name)

beforeAll(async () => {
  servers = await createTwoServers()
  ;({ cloud, venue, company } = servers)
  other = await cloud.company()
})
afterAll(() => servers.close())

describe('connecting a venue server', () => {
  it('refuses a wrong code', async () => {
    await expect(
      venue
        .anonymous()
        .call(syncApi.linkToCloud, { body: { cloudUrl: servers.cable.url, code: 'AAAAA-AAAAA' } }),
    ).rejects.toMatchObject({ code: 'wrong_code' })
  })

  it('copies the company, its menu and its people, and nothing of other companies', async () => {
    await sell(cloud, 4_500)
    const { code } = await company.owner.call(syncApi.connectVenue, {
      params: { branchId: company.branchId },
      body: { name: 'Back office PC' },
    })
    const answer = await venue
      .anonymous()
      .call(syncApi.linkToCloud, { body: { cloudUrl: servers.cable.url, code: code.toLowerCase() } })
    expect(answer.branchName).toBe('Main')
    await until('the venue to go live', async () => (await linkOf(venue)).state === 'live')

    const companies = await withSystem(venue.app.services.db, (tx) =>
      tx.selectFrom('identity.company').select('id').execute(),
    )
    expect(companies).toEqual([{ id: company.companyId }])
    expect(companies.map((c) => c.id)).not.toContain(other.companyId)

    const login = await venue.anonymous().call(identityApi.login, {
      body: { email: 'owner1@example.com', password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    inVenue = new Client(venue.app, {
      token: login.token,
      branchId: company.branchId,
      companyId: company.companyId,
    })
    const sellable = await inVenue.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })
    expect(sellable.items).toHaveLength(5)
    expect(await company.owner.call(syncApi.listServers)).toMatchObject([
      { state: 'live', online: true, waitingChanges: 0 },
    ])
  })

  it('reads at the venue what the cloud encrypted, although each server has its own secret', async () => {
    const secret = (t: TestApp) => t.app.services.config.secretKey
    expect(secret(cloud).equals(secret(venue))).toBe(false)
    const written = await cloud.as(company, async (ctx) => ({
      sealed: await ctx.seal('peanuts'),
      code: await ctx.keyedHash('GIFT-1234'),
    }))
    const read = await venue.as(company, async (ctx) => ({
      plain: await ctx.unseal([written.sealed]),
      code: await ctx.keyedHash('GIFT-1234'),
    }))
    expect(read).toEqual({ plain: ['peanuts'], code: written.code })
  })

  it('cannot be connected a second time', async () => {
    await expect(
      venue
        .anonymous()
        .call(syncApi.linkToCloud, { body: { cloudUrl: servers.cable.url, code: 'AAAAA-AAAAA' } }),
    ).rejects.toMatchObject({ code: 'already_in_use' })
  })

  it('leaves both sides with the same records', async () => {
    await servers.settled()
    expect(await everything(venue, company)).toEqual(await everything(cloud, company))
  })
})

describe('working together', () => {
  it('does not take writing the same again for a change', async () => {
    const id = servers.menu.items.latte
    const write = (priceFils: number) =>
      venue.as(company, ({ tx }) =>
        tx
          .updateTable('catalog.item')
          .set({ priceFils })
          .where('id', '=', id)
          .returning(['rowVersion', 'updatedAt'])
          .executeTakeFirstOrThrow(),
      )
    const logged = () =>
      venue.as(company, ({ tx }) =>
        tx.selectFrom('platform.changeLog').select('seq').where('rowId', '=', id).execute(),
      )
    const first = await write(2_345)
    const count = (await logged()).length
    expect(await write(2_345)).toEqual(first)
    expect(await logged()).toHaveLength(count)
    expect((await write(2_346)).rowVersion).toBeGreaterThan(first.rowVersion)
    expect(await logged()).toHaveLength(count + 1)
    await servers.settled()
  })

  it('carries changes both ways', async () => {
    await rename(cloud, servers.menu.items.latte, 'Caffè latte')
    await until(
      'the new name in the venue',
      async () => (await nameOf(venue, servers.menu.items.latte)) === 'Caffè latte',
    )
    await rename(venue, servers.menu.items.latte, 'Latte')
    await until(
      'the new name in the cloud',
      async () => (await nameOf(cloud, servers.menu.items.latte)) === 'Latte',
    )
    expect(await company.owner.call(syncApi.listConflicts)).toEqual([])
  })

  it('passes work for the branch to its server, as the same person', async () => {
    const device = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Till 1', kind: 'till' },
    })
    // Created in the venue, so it is there at once, before any sync.
    const rows = await venue.as(company, (ctx) =>
      ctx.tx
        .selectFrom('identity.device')
        .select(['name', 'rowNode'])
        .where('id', '=', device.device.id)
        .execute(),
    )
    expect(rows).toEqual([{ name: 'Till 1', rowNode: venue.app.services.nodeId }])
    const audit = await venue.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.audit')
        .select('actorName')
        .where('action', '=', 'identity.device_added')
        .execute(),
    )
    expect(audit).toEqual([{ actorName: 'Owner' }])
  })

  it('ignores a forged pass from outside', async () => {
    const response = await venue.app.http.inject({
      method: 'GET',
      url: '/api/identity/me',
      headers: {
        'x-mf-relay-key': 'f'.repeat(64),
        'x-mf-relay-session': encodeURIComponent(
          JSON.stringify({ kind: 'user', subjectId: crypto.randomUUID(), companyId: company.companyId }),
        ),
      },
    })
    expect(response.statusCode).toBe(401)
  })

  it('keeps other branches in the cloud', async () => {
    const second = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'AUH', venueTypes: ['cafe'] },
    })
    await sellIn(cloud, { ...company, branchId: second.id }, 900)
    await until('the branch itself in the venue', async () =>
      (await inVenue.call(identityApi.me)).branches.some((b) => b.id === second.id),
    )
    expect(await invoices(venue)).toEqual(['B1-000001'])
    await expect(inVenue.call(identityApi.listDevices, { branchId: second.id })).rejects.toMatchObject({
      code: 'other_branch',
    })
    // Its invoice lines have no branch of their own. They must not slip through either.
    const lines = await venue.as(company, (ctx) =>
      ctx.tx.selectFrom('tax.invoiceLine').select('id').execute(),
    )
    expect(lines).toHaveLength(1)
  })
})

describe('without a connection', () => {
  it('goes on selling, and sends everything once it is back', async () => {
    await servers.settled()
    await servers.unplug()
    await sell(venue, 1_000)
    await sell(venue, 2_000)
    expect((await linkOf(venue)).unsent).toBeGreaterThan(0)
    expect(await invoices(venue)).toEqual(['B1-000001', 'B1-000002', 'B1-000003'])

    // The cloud still shows its copy, says so, and refuses to change anything.
    const reading = await cloud.app.http.inject({
      method: 'GET',
      url: '/api/identity/devices',
      headers: { authorization: `Bearer ${company.owner.token}`, 'x-branch-id': company.branchId },
    })
    expect(reading.statusCode).toBe(200)
    expect(reading.headers['x-mf-copy']).toBe('true')
    await expect(
      company.owner.call(identityApi.createDevice, { body: { name: 'Till 2', kind: 'till' } }),
    ).rejects.toMatchObject({ code: 'venue_offline', status: 503 })

    servers.cable.plugIn()
    await until('the sales in the cloud', async () => (await invoices(cloud)).includes('B1-000003'))
    expect(await invoices(cloud)).toEqual(['B1-000001', 'B1-000002', 'B1-000003', 'B2-000001'])
  })

  it('keeps the later change when both sides changed the same record, and shows the other one', async () => {
    await servers.settled()
    await servers.unplug()
    await rename(cloud, servers.menu.items.mojito, 'Cloud mojito')
    await new Promise((resolve) => setTimeout(resolve, 5))
    await rename(venue, servers.menu.items.mojito, 'Venue mojito')
    servers.cable.plugIn()
    await until(
      'the same name everywhere',
      async () => (await nameOf(cloud, servers.menu.items.mojito)) === 'Venue mojito',
    )
    await servers.settled()
    expect(await nameOf(venue, servers.menu.items.mojito)).toBe('Venue mojito')
    const conflicts = await company.owner.call(syncApi.listConflicts)
    expect(conflicts).toMatchObject([
      { tableName: 'catalog.item', kept: { name: 'Venue mojito' }, dropped: { name: 'Cloud mojito' } },
    ])
    await company.owner.call(syncApi.resolveConflict, { params: { id: conflicts[0]?.id ?? '' } })
    expect(await company.owner.call(syncApi.listConflicts)).toEqual([])
  })

  it('says the dish, the field, both prices, who and where, and sets the chosen one', async () => {
    await servers.settled()
    await servers.unplug()
    const dish = servers.menu.items.latte
    const price = (t: TestApp, priceFils: number) =>
      t.as(company, (ctx) =>
        ctx.tx.updateTable('catalog.item').set({ priceFils }).where('id', '=', dish).execute(),
      )
    const priceNow = (t: TestApp) =>
      t
        .as(company, (ctx) =>
          ctx.tx.selectFrom('catalog.item').select('priceFils').where('id', '=', dish).executeTakeFirst(),
        )
        .then((r) => r?.priceFils)
    await price(cloud, 4_800)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await price(venue, 5_000)
    servers.cable.plugIn()
    await until('the later price everywhere', async () => (await priceNow(cloud)) === 5_000)
    await servers.settled()

    const [clash] = (await company.owner.call(syncApi.listConflicts)).filter((c) => c.rowId === dish)
    expect(clash?.thing).toBe('Latte')
    expect(clash?.fields).toEqual([
      {
        column: 'price_fils',
        kept: { kind: 'money', value: 5_000 },
        dropped: { kind: 'money', value: 4_800 },
        now: 'kept',
      },
    ])
    expect(clash?.sides).toMatchObject([
      { side: 'kept', venue: 'Back office PC', usable: false },
      { side: 'dropped', venue: null, usable: true },
    ])

    await company.owner.call(syncApi.useConflict, {
      params: { id: clash?.id ?? '' },
      body: { side: 'dropped' },
    })
    expect(await priceNow(cloud)).toBe(4_800)
    await until('the chosen price in the venue', async () => (await priceNow(venue)) === 4_800)
    expect(await company.owner.call(syncApi.listConflicts)).toEqual([])
    const history = await company.owner.call(catalogApi.priceHistory, { query: {} })
    expect(history.some((h) => h.newFils === 4_800)).toBe(true)
  })

  it('settles the same thing made on both sides, and shows a person what only they can solve', async () => {
    await servers.settled()
    await servers.unplug()
    const { menu } = servers
    const place = (t: TestApp) =>
      t.as(company, (ctx) =>
        ctx.tx
          .insertInto('catalog.sectionItem')
          .values({
            id: ctx.newId(),
            companyId: company.companyId,
            sectionId: menu.sectionId,
            itemId: twice,
            position: 5,
          })
          .execute(),
      )
    const addPerson = (t: TestApp, name: string) =>
      t.as(company, (ctx) =>
        ctx.tx
          .insertInto('identity.appUser')
          .values({ id: ctx.newId(), companyId: company.companyId, name, email: 'same@example.com' })
          .execute(),
      )
    const twice = menu.items.margherita
    for (const t of [cloud, venue]) {
      await t.as(company, (ctx) =>
        ctx.tx.deleteFrom('catalog.sectionItem').where('itemId', '=', twice).execute(),
      )
      await place(t)
    }
    await addPerson(cloud, 'Sara of the cloud')
    await addPerson(venue, 'Sara of the venue')
    servers.cable.plugIn()
    await servers.settled()

    const placed = (t: TestApp) =>
      t.as(company, (ctx) =>
        ctx.tx.selectFrom('catalog.sectionItem').select('id').where('itemId', '=', twice).execute(),
      )
    await until('one and the same place in the menu', async () => {
      const [inCloud, atVenue] = [await placed(cloud), await placed(venue)]
      return inCloud.length === 1 && atVenue.length === 1 && inCloud[0]?.id === atVenue[0]?.id
    })

    const open = (await company.owner.call(syncApi.listConflicts)).filter((c) => c.reason === 'duplicate')
    expect(open).toMatchObject([{ tableName: 'identity.app_user', dropped: { name: 'Sara of the venue' } }])
    await cloud.as(company, (ctx) =>
      ctx.tx
        .updateTable('identity.appUser')
        .set({ email: 'sara@example.com' })
        .where('name', '=', 'Sara of the cloud')
        .execute(),
    )
    await until('both people on both sides', async () => {
      const people = (t: TestApp) =>
        t.as(company, (ctx) =>
          ctx.tx.selectFrom('identity.appUser').select('id').where('name', 'like', 'Sara of%').execute(),
        )
      return (await people(cloud)).length === 2 && (await people(venue)).length === 2
    })
    expect((await company.owner.call(syncApi.listConflicts)).filter((c) => c.reason === 'duplicate')).toEqual(
      [],
    )
  }, 30_000)

  it('leaves decisions about the whole company to the cloud', async () => {
    await expect(
      inVenue.call(identityApi.createBranch, {
        body: { name: 'Third', emirate: 'DXB', venueTypes: ['cafe'] },
      }),
    ).rejects.toMatchObject({ code: 'cloud_only' })
    await expect(
      venue.anonymous().call(identityApi.signUp, {
        body: {
          companyName: 'Someone on the guest Wi-Fi',
          ownerName: 'X',
          email: 'x@example.com',
          password: 'correct horse battery',
          branch: { name: 'X', emirate: 'DXB', venueTypes: ['cafe'] },
        },
      }),
    ).rejects.toMatchObject({ code: 'sign_up_closed' })
  })

  it('does not let a venue change what only the cloud decides', async () => {
    await venue.as(company, (ctx) =>
      ctx.tx.updateTable('identity.company').set({ status: 'closed', name: 'New name' }).execute(),
    )
    await until(
      'the name in the cloud',
      async () => (await company.owner.call(identityApi.me)).company.name === 'New name',
    )
    const row = await cloud.as(company, (ctx) =>
      ctx.tx.selectFrom('identity.company').select('status').executeTakeFirstOrThrow(),
    )
    expect(row.status).toBe('trial')
    await venue.as(company, (ctx) =>
      ctx.tx.updateTable('identity.company').set({ status: 'trial' }).execute(),
    )
    await servers.settled()
  })
})

describe('moving back to the cloud', () => {
  it('hands the branch back with everything in it', async () => {
    await servers.settled()
    await sell(venue, 3_000)
    await company.owner.call(syncApi.takeBack, { params: { branchId: company.branchId }, body: {} })
    expect(await invoices(cloud)).toContain('B1-000004')
    expect((await sell(cloud, 100)).number).toBe('B1-000005')
    await until('the venue to stop', async () => (await linkOf(venue)).state === 'replaced')
    await expect(inVenue.call(identityApi.listDevices)).rejects.toMatchObject({ code: 'server_replaced' })
  })
})
