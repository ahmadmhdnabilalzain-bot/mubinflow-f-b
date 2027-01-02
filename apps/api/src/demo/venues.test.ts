import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  bakeryApi,
  cafeApi,
  guestsApi,
  hotelApi,
  identityApi,
  nightlifeApi,
  purchasingApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp } from '../../test/harness.ts'
import { DEMO_KINDS, demoLogin, type SmallKind, seedVenue } from './venues.ts'

let t: TestApp
const dataDir = mkdtempSync(path.join(tmpdir(), 'mf-venues-'))
const seed = (kind: SmallKind) =>
  seedVenue({ ...t.app.services.config, dataDir }, kind, () => {}, { days: 8, now: t.clock.now() })

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(async () => {
  await t.close()
  rmSync(dataDir, { recursive: true, force: true })
})

async function owner(kind: SmallKind) {
  const login = await t.anonymous().call(identityApi.login, { body: demoLogin(kind) })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  const client = new Client(t.app, { token: login.token })
  client.branchId = (await client.call(identityApi.me)).branches[0]?.id
  return client
}

it('makes a café with cups waiting', async () => {
  await seed('cafe')
  const cups = await (await owner('cafe')).call(cafeApi.cups)
  expect(cups.map((c) => c.name)).toContain('Noor')
  // Seeding again changes nothing.
  await seed('cafe')
}, 120_000)

it('makes a beach hotel with booked sunbeds and room charges', async () => {
  await seed('hotel')
  const huda = await owner('hotel')
  const beach = await huda.call(hotelApi.beachDay, { query: {} })
  expect(beach.spots).toHaveLength(12)
  expect(beach.bookings.length).toBeGreaterThan(2)
  expect((await huda.call(hotelApi.postings, { query: {} })).length).toBe(2)
}, 120_000)

it('makes a bakery with cakes to make', async () => {
  await seed('bakery')
  const orders = await (await owner('bakery')).call(bakeryApi.orders, { query: {} })
  expect(orders).toHaveLength(3)
}, 120_000)

it('makes a club with tonight at the door', async () => {
  await seed('nightclub')
  const huda = await owner('nightclub')
  const events = await huda.call(nightlifeApi.events)
  expect(JSON.stringify(events)).toContain('Rooftop Evening')
}, 120_000)

it.each(DEMO_KINDS.filter((k) => ['cafeteria', 'fine_dining', 'bar', 'cloud_kitchen'].includes(k)))(
  'makes a %s with its weeks of trade',
  async (kind) => {
    await seed(kind as SmallKind)
    const huda = await owner(kind as SmallKind)
    expect((await huda.call(guestsApi.list, { query: {} })).items.length).toBeGreaterThan(5)
    const receipts = await huda.call(purchasingApi.receipts)
    expect(receipts.length).toBeGreaterThan(0)
  },
  120_000,
)
