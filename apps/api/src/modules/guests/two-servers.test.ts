import { guestsApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { createTwoServers, sell, until } from '../../../test/two-servers.ts'
import { findMissingRegulars } from './application/rhythm.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The owner in the cloud. */
let cloud: Client
/** The till, talking to the server in the venue. */
let till: Client
/** A gift card code and a guest that the cloud knew before the venue server was there. */
let card: string
let early: { id: string; regularNumber: string }

beforeAll(async () => {
  servers = await createTwoServers()
  cloud = servers.company.owner
  early = await add(cloud, 'Layla', '0501230001')
  await cloud.call(guestsApi.setAllergies, {
    params: { id: early.id },
    body: { allergies: [{ allergen: 'peanuts', note: 'severe' }], consent: true },
  })
  card = (await cloud.call(guestsApi.issueValue, { body: { kind: 'gift_card', amount: 10_000 } })).code
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  till = new Client(servers.venue.app, { token: login.token, branchId: servers.company.branchId })
}, 40_000)
afterAll(() => servers.close())

const add = (who: Client, name: string, phone: string) =>
  who.call(guestsApi.create, { body: { name, phones: [phone] } })
const profile = (who: Client, id: string) => who.call(guestsApi.get, { params: { id } })
const search = async (who: Client, q: string) => (await who.call(guestsApi.list, { query: { q } })).items
const allergens = async (who: Client, id: string) =>
  ((await profile(who, id)).allergies ?? []).map((a) => a.allergen)
const allergies = (who: Client, id: string, list: ('peanuts' | 'milk' | 'sesame')[]) =>
  who.call(guestsApi.setAllergies, {
    params: { id },
    body: { allergies: list.map((allergen) => ({ allergen, note: null })), consent: list.length > 0 },
  })
const rows = (t: TestApp, table: 'guests.health' | 'guests.phone' | 'guests.guest') =>
  t.as(servers.company, (ctx) => ctx.tx.selectFrom(table).selectAll().orderBy('id').execute())
const inStep = async () => {
  await servers.settled()
  await servers.cloud.drainEvents()
  await servers.settled()
  await servers.venue.drainEvents()
  await servers.settled()
}

describe('guests with a server in the venue', () => {
  it('reads allergies and gift cards from the cloud while the line is down', async () => {
    await inStep()
    await servers.unplug()
    const [found] = await till.call(guestsApi.lookup, { query: { q: early.regularNumber } })
    expect(found?.allergies).toEqual([{ allergen: 'peanuts', note: 'severe' }])
    expect(await till.call(guestsApi.checkValue, { body: { code: card } })).toMatchObject({
      balance: 10_000,
    })
    servers.cable.plugIn()
    await inStep()
  }, 30_000)

  it('keeps the allergies added on both sides, and a removal', async () => {
    const guest = await add(cloud, 'Omar', '0501230002')
    await allergies(cloud, guest.id, ['peanuts'])
    await inStep()
    await servers.unplug()
    await allergies(till, guest.id, ['peanuts', 'milk'])
    await allergies(cloud, guest.id, ['peanuts', 'sesame'])
    servers.cable.plugIn()
    await inStep()
    for (const who of [cloud, till]) {
      expect(await allergens(who, guest.id)).toEqual(['milk', 'peanuts', 'sesame'])
    }
    await servers.unplug()
    await allergies(till, guest.id, ['milk', 'sesame'])
    servers.cable.plugIn()
    await inStep()
    for (const who of [cloud, till]) expect(await allergens(who, guest.id)).toEqual(['milk', 'sesame'])
    for (const t of [servers.cloud, servers.venue]) {
      expect(JSON.stringify(await rows(t, 'guests.health'))).not.toMatch(/peanuts|milk|sesame/)
    }
  }, 40_000)

  it('makes one guest of a new number entered on both sides', async () => {
    await servers.unplug()
    const onSite = await add(till, 'Aisha at the till', '0501230003')
    const inCloud = await add(cloud, 'Aisha online', '0501230003')
    expect(onSite.id).toBe(inCloud.id)
    servers.cable.plugIn()
    await inStep()
    for (const who of [cloud, till]) {
      expect((await search(who, '0501230003')).map((g) => g.id)).toEqual([onSite.id])
    }
    // Somebody who moved to another number leaves the old one free for a new person.
    await cloud.call(guestsApi.update, {
      params: { id: onSite.id },
      body: { name: 'Aisha', phones: ['0501230009'] },
    })
    const next = await add(cloud, 'Newcomer', '0501230003')
    expect(next.id).not.toBe(onSite.id)
    await inStep()
    expect((await search(till, '0501230003')).map((g) => g.name)).toEqual(['Newcomer'])
  }, 40_000)

  it('gives the younger guest a new number when both sides drew the same one', async () => {
    await servers.unplug()
    const older = await add(cloud, 'Older', '0501230004')
    const younger = await add(till, 'Younger', '0501230005')
    // Draw the same number, which chance would do once in thousands.
    await servers.venue.as(servers.company, (ctx) =>
      ctx.tx
        .updateTable('guests.guest')
        .set({ regularNumber: Number(older.regularNumber) })
        .where('id', '=', younger.id)
        .execute(),
    )
    servers.cable.plugIn()
    await servers.settled()
    const both = await search(cloud, older.regularNumber)
    expect(both.map((g) => g.name).sort()).toEqual(['Older', 'Younger'])
    await inStep()
    await until('the new number to reach the venue', async () => {
      await servers.venue.drainEvents()
      return (await search(till, older.regularNumber)).length === 1
    })
    for (const who of [cloud, till]) {
      expect((await search(who, older.regularNumber)).map((g) => g.id)).toEqual([older.id])
      const renumbered = (await profile(who, younger.id)).regularNumber
      expect(renumbered).not.toBe(older.regularNumber)
      expect((await search(who, renumbered)).map((g) => g.id)).toEqual([younger.id])
    }
  }, 40_000)

  it('counts visits made in the venue, and takes back an alarm that was wrong', async () => {
    const regular = await add(cloud, 'Regular', '0501230006')
    await inStep()
    await servers.unplug()
    await sell(servers.venue, servers.company, 4_000, regular.id)
    await servers.venue.drainEvents()
    expect((await profile(till, regular.id)).habits?.visits).toBe(1)
    // The cloud has not heard of the visit and thinks they stayed away.
    await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx
        .insertInto('guests.slip')
        .values({
          id: crypto.randomUUID(),
          companyId: ctx.companyId,
          guestId: regular.id,
          lastVisit: '2026-11-01',
          detectedOn: '2027-01-02',
          daysSince: 62,
          usualDays: 7,
        })
        .execute(),
    )
    servers.cable.plugIn()
    await inStep()
    await until('the cloud to count the visit', async () => {
      await servers.cloud.drainEvents()
      return (await profile(cloud, regular.id)).habits?.visits === 1
    })
    const slips = await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx.selectFrom('guests.slip').selectAll().where('guestId', '=', regular.id).execute(),
    )
    expect(slips).toEqual([])
    expect(await servers.cloud.as(servers.company, findMissingRegulars)).toBe(0)
  }, 40_000)

  it('leaves decisions about the whole company to the cloud', async () => {
    await expect(till.call(guestsApi.campaigns)).rejects.toMatchObject({ code: 'cloud_only' })
    await expect(till.call(guestsApi.erase, { params: { id: early.id } })).rejects.toMatchObject({
      code: 'cloud_only',
    })
    await expect(
      till.call(guestsApi.merge, { body: { fromId: early.id, intoId: early.id } }),
    ).rejects.toMatchObject({ code: 'cloud_only' })
  })
})
