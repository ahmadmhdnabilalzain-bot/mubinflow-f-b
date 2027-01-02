import { complaintsApi, familyApi, guestsApi, identityApi, promisesApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { createTwoServers, linkOf, until } from '../../../test/two-servers.ts'
import { followUpComplaints } from './application/complaint-cases.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
let cloud: Client
/** The till, talking to the server in the venue. */
let till: Client

beforeAll(async () => {
  servers = await createTwoServers()
  cloud = servers.company.owner
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  till = new Client(servers.venue.app, { token: login.token, branchId: servers.company.branchId })
}, 40_000)
afterAll(() => servers.close())

async function reconnect(): Promise<void> {
  servers.cable.plugIn()
  await until('the venue to be back', async () => (await linkOf(servers.venue)).online)
  await servers.settled()
}

const add = (who: Client, name: string, phone: string) =>
  who.call(guestsApi.create, { body: { name, phones: [phone] } })
const feedback = async (who: Client) => (await who.call(guestsApi.feedback, { query: { show: 'all' } })).items
const asks = (t: TestApp) =>
  t.as(servers.company, async (ctx) =>
    (
      await ctx.tx
        .selectFrom('platform.event')
        .select('payload')
        .where('type', '=', 'guests.question_for_guest')
        .execute()
    ).map((e) => (e.payload as { link: string }).link),
  )

describe('a complaint with a server in the venue', () => {
  it('is dealt with offline, asked about by the branch, and reopened by an answer given in the cloud', async () => {
    const guest = await add(cloud, 'Saif', '0501230101')
    await servers.settled()
    await servers.unplug()
    await till.call(guestsApi.addFeedback, { body: { guestId: guest.id, rating: 1 } })
    const [row] = await feedback(till)
    const id = row?.id as string
    await till.call(guestsApi.handleFeedback, {
      params: { id },
      body: { note: 'Said sorry at the table', costFils: 2_000, askOk: true },
    })
    await reconnect()
    expect((await feedback(cloud)).find((f) => f.id === id)).toMatchObject({
      handledNote: 'Said sorry at the table',
      complaint: { otherCostFils: 2_000, askOk: true },
    })

    servers.venue.clock.advance({ days: 4 })
    // The branch's own server asks, and only it: the question is not asked twice.
    await servers.venue.as({ ...servers.company, branchId: servers.company.branchId }, followUpComplaints)
    await servers.venue.drainEvents()
    await servers.settled()
    const [link] = await asks(servers.venue)
    expect(await asks(servers.cloud)).toEqual([])
    const token = link?.split('/ask/')[1] as string
    await servers.cloud.anonymous().call(complaintsApi.answer, { params: { token }, body: { answer: 'no' } })
    await servers.settled()
    for (const who of [cloud, till]) {
      expect((await feedback(who)).find((f) => f.id === id)).toMatchObject({
        handledAt: null,
        complaint: { answer: 'no' },
      })
    }
  }, 60_000)
})

describe('the promise book with a server in the venue', () => {
  it('shows and closes a promise while the line is down', async () => {
    const guest = await add(cloud, 'Mona', '0501230102')
    // The cloud passes a branch's work on to its own server, which has to know the guest first.
    await servers.settled()
    const { id } = await cloud.call(promisesApi.make, { body: { guestId: guest.id, what: 'Dessert on us' } })
    await servers.settled()
    await servers.unplug()
    const [found] = await till.call(guestsApi.lookup, { query: { q: '0501230102' } })
    expect(found?.promises.map((p) => p.what)).toEqual(['Dessert on us'])
    await till.call(promisesApi.keep, { params: { id } })
    await reconnect()
    for (const who of [cloud, till]) {
      expect(await who.call(promisesApi.list, { query: {} })).toEqual([])
    }
  }, 60_000)
})

describe('why a regular left, with a server in the venue', () => {
  it('is written down at the venue while the line is down and counted in the cloud', async () => {
    const guest = await add(cloud, 'Omar', '0501230103')
    const slip = crypto.randomUUID()
    await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx
        .insertInto('guests.slip')
        .values({
          id: slip,
          companyId: ctx.companyId,
          guestId: guest.id,
          lastVisit: '2026-11-01',
          detectedOn: '2027-01-01',
          daysSince: 61,
          usualDays: 7,
        })
        .execute(),
    )
    await servers.settled()
    await servers.unplug()
    await till.call(complaintsApi.writeWhy, { params: { id: slip }, body: { why: 'moved' } })
    await reconnect()
    for (const who of [cloud, till]) {
      expect((await who.call(complaintsApi.whyFigures)).reasons).toEqual([{ reason: 'moved', count: 1 }])
    }
  }, 60_000)
})

describe('the family card with a server in the venue', () => {
  it('is read and written while the line is down, and sealed on both', async () => {
    const guest = await add(cloud, 'Huda', '0501230104')
    await servers.settled()
    await servers.unplug()
    await till.call(familyApi.save, {
      params: { id: guest.id, childId: crypto.randomUUID() },
      body: { name: 'Omar', birthYear: 2020, birthMonth: 1, allergies: ['milk'], consent: true },
    })
    await reconnect()
    for (const who of [cloud, till]) {
      expect(await who.call(familyApi.children, { params: { id: guest.id } })).toMatchObject([
        { name: 'Omar', allergies: ['milk'] },
      ])
    }
    for (const server of [servers.cloud, servers.venue]) {
      const rows = await server.as(servers.company, (ctx) =>
        ctx.tx.selectFrom('guests.child').selectAll().execute(),
      )
      expect(JSON.stringify(rows)).not.toMatch(/Omar|milk/)
    }
  }, 60_000)
})
