import { floorApi, guestsApi, identityApi, reservationsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { decrypt, pushPhone } from '../../../test/push-fixture.ts'
import { createTwoServers, linkOf, sell, until } from '../../../test/two-servers.ts'
import { setPushTransport } from '../../platform/notices/send.ts'
import { sendAppOffers, subscribeApp } from './application/app-offers.ts'
import { prepareCampaigns } from './application/campaigns.ts'
import { findMissingRegulars } from './application/rhythm.ts'
import { redeem, spend } from './index.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The owner in the cloud. */
let cloud: Client
/** The till, talking to the server in the venue. */
let till: Client
/** What the cloud knew before the venue server was there. */
let early: { id: string; regularNumber: string }
let card: string
let reward: string
let otherBranch: string

beforeAll(async () => {
  servers = await createTwoServers()
  const { company } = servers
  cloud = company.owner
  otherBranch = (
    await cloud.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['cafe'] },
    })
  ).id
  await cloud.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
  early = await add(cloud, 'Layla', '0501230001')
  await allergies(cloud, early.id, ['peanuts'])
  card = (await cloud.call(guestsApi.issueValue, { body: { kind: 'gift_card', amount: 10_000 } })).code
  reward = crypto.randomUUID()
  await cloud.call(guestsApi.saveReward, {
    params: { id: reward },
    body: { name: 'Dessert', paysWith: 'points', cost: 100, gives: 'amount', amountFils: 2_000 },
  })
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  till = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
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
const stored = (t: TestApp, table: 'guests.health' | 'platform.syncWaiting') =>
  t.as(servers.company, (ctx) => ctx.tx.selectFrom(table).selectAll().execute())

/** Both have everything of the other, and have done what follows from it. */
async function inStep(): Promise<void> {
  const arrived = async () => {
    await servers.settled()
    const { rows } = await servers.cloud.as(servers.company, async (ctx) => ({
      rows: await ctx.tx
        .selectFrom('platform.changeLog')
        .select('seq')
        .orderBy('seq', 'desc')
        .limit(1)
        .execute(),
    }))
    const peer = await servers.venue.as(servers.company, (ctx) =>
      ctx.tx.selectFrom('platform.syncPeer').select('receivedPosition').executeTakeFirstOrThrow(),
    )
    return (
      Number(peer.receivedPosition) >= Number(rows[0]?.seq ?? 0) && (await linkOf(servers.venue)).unsent === 0
    )
  }
  // Handlers write records of their own, which travel in turn.
  for (let round = 0; round < 3; round++) {
    await until('both to be in step', arrived)
    await servers.cloud.drainEvents()
    await servers.venue.drainEvents()
  }
  await until('both to be in step', arrived)
}
async function reconnect(): Promise<void> {
  servers.cable.plugIn()
  await until('the venue to be back', async () => (await linkOf(servers.venue)).online)
  await inStep()
}

describe('guests with a server in the venue', () => {
  it('reads allergies and gift cards from the cloud while the line is down', async () => {
    await inStep()
    await servers.unplug()
    const [found] = await till.call(guestsApi.lookup, { query: { q: early.regularNumber } })
    expect(found?.allergies).toEqual([{ allergen: 'peanuts', note: null }])
    expect(await till.call(guestsApi.checkValue, { body: { code: card } })).toMatchObject({
      balance: 10_000,
    })
    await reconnect()
  }, 30_000)

  it('keeps the allergies added on both sides, and a removal', async () => {
    const guest = await add(cloud, 'Omar', '0501230002')
    await allergies(cloud, guest.id, ['peanuts'])
    await inStep()
    await servers.unplug()
    await allergies(till, guest.id, ['peanuts', 'milk'])
    await allergies(cloud, guest.id, ['peanuts', 'sesame'])
    await reconnect()
    for (const who of [cloud, till]) {
      expect(await allergens(who, guest.id)).toEqual(['milk', 'peanuts', 'sesame'])
    }
    await servers.unplug()
    await allergies(till, guest.id, ['milk', 'sesame'])
    await reconnect()
    for (const who of [cloud, till]) expect(await allergens(who, guest.id)).toEqual(['milk', 'sesame'])
    for (const t of [servers.cloud, servers.venue]) {
      expect(JSON.stringify(await stored(t, 'guests.health'))).not.toMatch(/peanuts|milk|sesame/)
    }
  }, 40_000)

  it('makes one guest of a new number entered on both sides', async () => {
    await servers.unplug()
    const onSite = await add(till, 'Aisha at the till', '0501230003')
    const online = await add(cloud, 'Aisha online', '0501230003')
    expect(onSite.id).toBe(online.id)
    await reconnect()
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
    servers.venue.clock.advance({ seconds: 5 })
    const younger = await add(till, 'Younger', '0501230005')
    // Draw the same number, which chance would do once in thousands.
    await servers.venue.as(servers.company, (ctx) =>
      ctx.tx
        .updateTable('guests.guest')
        .set({ regularNumber: Number(older.regularNumber) })
        .where('id', '=', younger.id)
        .execute(),
    )
    await reconnect()
    const renumbered = (await profile(cloud, younger.id)).regularNumber
    expect(renumbered).not.toBe(older.regularNumber)
    // Typed digits also find phone numbers that contain them, so only who has the number itself is compared.
    const holders = async (who: typeof cloud, number: string) =>
      (await search(who, number)).filter((g) => g.regularNumber === number).map((g) => g.id)
    for (const who of [cloud, till]) {
      expect(await holders(who, older.regularNumber)).toEqual([older.id])
      expect(await holders(who, renumbered)).toEqual([younger.id])
    }
    // Until the cloud has done that, a search by the number shows both.
    await servers.venue.as(servers.company, (ctx) =>
      ctx.tx
        .updateTable('guests.guest')
        .set({ regularNumber: Number(older.regularNumber) })
        .where('id', '=', younger.id)
        .execute(),
    )
    expect(
      (await search(till, older.regularNumber)).filter((g) => g.regularNumber === older.regularNumber),
    ).toHaveLength(2)
    await inStep()
  }, 40_000)

  it('shows at the venue the figures the cloud worked out from every branch', async () => {
    const regular = await add(cloud, 'Regular', '0501230006')
    await sell(servers.cloud, { ...servers.company, branchId: otherBranch }, 6_000, regular.id)
    await servers.cloud.drainEvents()
    await inStep()
    await servers.unplug()
    await sell(servers.venue, servers.company, 4_000, regular.id)
    await servers.venue.drainEvents()
    // A venue works nothing out itself: it only has its own sales.
    expect((await profile(till, regular.id)).habits?.visits).toBe(1)
    // The cloud has not heard of today's visit and thinks they stayed away.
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
    await reconnect()
    for (const who of [cloud, till]) {
      expect((await profile(who, regular.id)).habits).toMatchObject({ totalFils: 10_000 })
    }
    const slips = await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx.selectFrom('guests.slip').selectAll().where('guestId', '=', regular.id).execute(),
    )
    expect(slips).toEqual([])
    expect(await servers.cloud.as(servers.company, findMissingRegulars)).toBe(0)
  }, 40_000)

  it('lets a card and points be spent on both sides, then tells the owner', async () => {
    const guest = await add(cloud, 'Spender', '0501230007')
    await cloud.call(guestsApi.adjustLoyalty, {
      params: { id: guest.id },
      body: { amount: 100, reason: 'Opening balance' },
    })
    await inStep()
    await servers.unplug()
    for (const t of [servers.venue, servers.cloud]) {
      await t.as(servers.company, async (ctx) => {
        await spend(ctx, { code: card, amount: 10_000, sourceId: crypto.randomUUID() })
        await redeem(ctx, { guestId: guest.id, rewardId: reward, checkId: crypto.randomUUID() })
      })
    }
    await reconnect()
    for (const who of [cloud, till]) {
      expect(await who.call(guestsApi.checkValue, { body: { code: card } })).toMatchObject({
        balance: -10_000,
      })
      const { state } = await who.call(guestsApi.loyalty, { params: { id: guest.id } })
      expect(state.points).toBe(-100)
    }
    const told = await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select('kind')
        .where('kind', 'like', 'guests.overspent%')
        .orderBy('kind')
        .execute(),
    )
    expect([...new Set(told.map((n) => n.kind))]).toEqual([
      'guests.overspent_card',
      'guests.overspent_points',
    ])
    // The notice says how much the card is short by, so the owner knows what is at stake.
    const [short] = await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select('params')
        .where('kind', '=', 'guests.overspent_card')
        .execute(),
    )
    expect((short?.params as { amountFils?: number } | undefined)?.amountFils).toBeGreaterThan(0)
    for (const t of [servers.cloud, servers.venue]) {
      expect(await stored(t, 'platform.syncWaiting')).toEqual([])
    }
  }, 40_000)

  it('forgets at the venue somebody erased in the cloud while the line was down', async () => {
    const booking = await till.call(reservationsApi.book, {
      body: { date: '2027-01-02', time: '20:00', partySize: 2, name: 'Forgettable', phone: '0501230008' },
    })
    await inStep()
    const [guest] = await search(cloud, '0501230008')
    expect(guest?.name).toBe('Forgettable')
    await servers.unplug()
    await cloud.call(guestsApi.erase, { params: { id: guest?.id ?? '' } })
    await servers.cloud.drainEvents()
    // The venue does not know yet and goes on working with the booking and the profile.
    await till.call(reservationsApi.change, { params: { id: booking.id }, body: { notes: 'By the window' } })
    await till.call(guestsApi.update, {
      params: { id: guest?.id ?? '' },
      body: { name: 'Forgettable', phones: ['0501230008'], note: 'Likes the window' },
    })
    await reconnect()
    for (const t of [servers.cloud, servers.venue]) {
      const left = await t.as(servers.company, async (ctx) => ({
        bookings: await ctx.tx.selectFrom('reservations.reservation').selectAll().execute(),
        guests: await ctx.tx
          .selectFrom('guests.guest')
          .selectAll()
          .where('id', '=', guest?.id ?? '')
          .execute(),
        phones: await ctx.tx
          .selectFrom('guests.phone')
          .selectAll()
          .where('guestId', '=', guest?.id ?? '')
          .execute(),
      }))
      expect(JSON.stringify(left)).not.toMatch(/Forgettable|971501230008|window/)
      expect(left.bookings).toMatchObject([{ guestId: null, phone: null }])
    }
    const announced = await servers.venue.as(servers.company, (ctx) =>
      ctx.tx.selectFrom('platform.event').select('id').where('type', '=', 'guests.erased').execute(),
    )
    expect(announced).toHaveLength(1)
  }, 60_000)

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

describe('a phone signed up for offers at the venue server', () => {
  it('is written to by the cloud, which can read what the venue sealed', async () => {
    const { company, venue } = servers
    const device = pushPhone()
    const guest = await add(cloud, 'Noor', '0501239876')
    await inStep()
    await venue.as(company, (ctx) =>
      subscribeApp(
        ctx.inBranch(company.branchId),
        guest.id,
        { endpoint: 'https://push.example.com/noor', keys: device.keys, path: '/order/here' },
        'en',
      ),
    )
    const reached: string[] = []
    setPushTransport(servers.cloud.app.services, async (_endpoint, _headers, body) => {
      reached.push(JSON.parse(decrypt(body, device.ecdh, device.auth)).url)
      return 201
    })
    await cloud.call(guestsApi.saveMarketingSettings, {
      body: { from: '07:00', to: '21:00', maxPerWeek: 5, approvalConfirmed: true },
    })
    await inStep()
    servers.cloud.clock.set('2027-01-20T06:00:00Z')
    await cloud.call(guestsApi.createCampaign, {
      body: {
        name: 'From the venue',
        audience: { ready: 'all' },
        channel: 'app',
        messageEn: 'Come back',
        messageAr: 'عودوا إلينا',
        sendAt: '2027-01-20T06:00:00Z',
      },
    })
    await servers.cloud.as(company, prepareCampaigns)
    await servers.cloud.as(company, sendAppOffers)
    expect(reached).toEqual(['/order/here'])
  }, 60_000)
})
