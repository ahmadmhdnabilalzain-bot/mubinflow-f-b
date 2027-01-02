import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { guestsApi, identityApi, reservationsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp } from '../../test/harness.ts'
import { seedDemo } from './index.ts'
import { DEMO_LOGIN } from './venue.ts'

let t: TestApp
const dataDir = mkdtempSync(path.join(tmpdir(), 'mf-demo-'))
const said: string[] = []
const seed = () =>
  seedDemo({ ...t.app.services.config, dataDir }, (text) => said.push(text), {
    days: 50,
    now: t.clock.now(),
    crowd: 0.05,
  })

beforeAll(async () => {
  t = await createTestApp()
  await seed()
}, 240_000)
afterAll(async () => {
  await t.close()
  rmSync(dataDir, { recursive: true, force: true })
})

async function owner(): Promise<Client> {
  const login = await t.anonymous().call(identityApi.login, { body: DEMO_LOGIN })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  const client = new Client(t.app, { token: login.token })
  client.branchId = (await client.call(identityApi.me)).branches[0]?.id
  return client
}

it('makes a restaurant with regulars, one of them missing, and bookings for tonight', async () => {
  const huda = await owner()
  const { items } = await huda.call(guestsApi.list, { query: { q: 'Mohammed' } })
  expect(items[0]?.visits).toBeGreaterThan(5)
  const slipping = await huda.call(guestsApi.slipping)
  // Came every five days and then stopped.
  expect(slipping.items.map((s) => s.name)).toContain('Yusuf Demir')
  const day = await huda.call(reservationsApi.day, { query: { date: '2027-01-01' } })
  expect(day.reservations.length).toBeGreaterThan(3)
})

it('leaves no job or event undone', async () => {
  const { rows } = await t.app.services.pool
    .query(`begin; select set_config('app.system', 'on', true);
    select (select count(*)::int from platform.event_delivery where status <> 'done') as events,
      (select count(*)::int from platform.job_run where status <> 'done') as jobs; commit`)
    .then((r) => (r as unknown as { rows: { events: number; jobs: number }[] }[])[2] ?? { rows: [] })
  expect(rows).toEqual([{ events: 0, jobs: 0 }])
})

it('does nothing the second time', async () => {
  await seed()
  expect(said.at(-1)).toBe('The demo company is already there')
})
