import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  complianceApi,
  devicesApi,
  guestsApi,
  identityApi,
  paymentsApi,
  peopleApi,
  purchasingApi,
  reservationsApi,
  stockApi,
} from '@mubinflow/contracts'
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
    // Every punch is a sign-in: a few days show it works without slowing the test.
    attendanceDays: 3,
  })

beforeAll(async () => {
  t = await createTestApp()
  await seed()
  // Weeks of a restaurant, played through the product: about 100 seconds alone, far more on a busy machine.
}, 600_000)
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

it('closes a shift every day and matches card money to payouts', async () => {
  const huda = await owner()
  const range = { from: '2026-11-12', to: '2027-01-01' }
  const shifts = await huda.call(paymentsApi.shifts, { query: range })
  expect(shifts.filter((s) => s.status === 'closed').length).toBeGreaterThan(40)
  expect(shifts.some((s) => s.countedCashFils !== s.expectedCashFils)).toBe(true)
  expect((await huda.call(paymentsApi.settlements)).length).toBeGreaterThan(20)
})

it('leaves no job or event undone', async () => {
  const { rows } = await t.app.services.pool
    .query(`begin; select set_config('app.system', 'on', true);
    select (select count(*)::int from platform.event_delivery where status <> 'done') as events,
      (select count(*)::int from platform.job_run where status <> 'done') as jobs; commit`)
    .then((r) => (r as unknown as { rows: { events: number; jobs: number }[] }[])[2] ?? { rows: [] })
  expect(rows).toEqual([{ events: 0, jobs: 0 }])
})

it('shows an order its supplier confirmed and a bill waiting to be checked', async () => {
  const huda = await owner()
  const orders = await huda.call(purchasingApi.orders)
  expect(orders.some((o) => o.sends.some((send) => send.confirmedAt !== null))).toBe(true)
  expect(await huda.call(purchasingApi.billDrafts)).toMatchObject([{ status: 'ready', number: 'PB-9001' }])
})

it('keeps its store room and its safety book in order', async () => {
  const huda = await owner()
  const stock = await huda.call(stockApi.list)
  expect(stock.length).toBeGreaterThan(20)
  expect(stock.filter((s) => s.onHandQty < 0).map((s) => s.name)).toEqual([])
  const { tasks } = await huda.call(complianceApi.today)
  expect(tasks.filter((t) => t.dueAt === null && t.status === 'missed').map((t) => t.title.en)).toEqual([])
})

it('warns guests about everything its recipes contain', async () => {
  const huda = await owner()
  const dishes = await huda.call(stockApi.dishes)
  const silent = dishes
    .filter((d) => d.unmarkedAllergens.length > 0)
    .map((d) => `${d.name}: ${d.unmarkedAllergens.join(', ')}`)
  expect(dishes.length).toBeGreaterThan(20)
  expect(silent).toEqual([])
})

it('records attendance that fits the rota', async () => {
  const huda = await owner()
  const { rows } = await huda.call(peopleApi.attendance, { query: { from: '2026-12-30', to: '2026-12-31' } })
  const worked = rows.filter((r) => r.workedMinutes > 0)
  expect(worked.length).toBeGreaterThan(12)
  expect(worked.every((r) => r.planned !== null && r.breakMinutes === 60)).toBe(true)
  expect(rows.filter((r) => r.status === 'missing_punch' || r.status === 'absent')).toEqual([])
})

it('does nothing the second time', async () => {
  await seed()
  expect(said.at(-1)).toBe('The demo company is already there')
})

it('has practice printers with tonight’s pages and nothing waiting for a computer', async () => {
  const huda = await owner()
  const { peripherals } = await huda.call(devicesApi.hardware)
  expect(peripherals.map((p) => [p.name, p.connection])).toEqual([
    ['Counter printer', 'test'],
    ['Kitchen printer', 'test'],
    ['Label printer', 'test'],
  ])
  await t.drainEvents()
  const recent = await huda.call(devicesApi.jobs, { query: { show: 'recent' } })
  expect(recent.filter((job) => job.kind === 'ticket').length).toBeGreaterThan(0)
  expect(await huda.call(devicesApi.jobs, { query: { show: 'problems' } })).toEqual([])
})
