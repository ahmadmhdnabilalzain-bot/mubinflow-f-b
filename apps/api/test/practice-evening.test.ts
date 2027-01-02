import {
  devicesApi,
  identityApi,
  insightsApi,
  nightlifeApi,
  orderingApi,
  paymentsApi,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type FakePrinter, fakePrinter } from '../../bridge/test/fake-printer.ts'
import { withSystem } from '../src/platform/db.ts'
import { addPrinter, route, startBridge } from './devices-fixture.ts'
import { seedTables } from './floor-fixture.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'
import { giveTrn } from './payments-fixture.ts'

// A whole practice evening on one till of a venue that sells already, with printers, a customer screen and every kind
// of thing a cashier does. Afterwards no table outside ordering may differ, and nothing may have reached paper.

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let trainee: Client
let tillId: string
let printer: FakePrinter
let bridge: Awaited<ReturnType<typeof startBridge>>
const id = () => crypto.randomUUID()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true, venueTypes: ['restaurant', 'bar'] })
  await giveTrn(company)
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  await t.app.http.listen({ port: 0, host: '127.0.0.1' })
  printer = await fakePrinter()
  bridge = await startBridge(t.app, company.owner, company.branchId)
  await addPrinter(company.owner, 'Everything', printer.address, {
    drawer: true,
    routes: [route('kitchen', { areas: ['pizza', 'grill', 'kitchen', 'bar', 'coffee'] }), route('receipt')],
  })

  const manager = await t.person(company, 'manager', { pin: '9753', name: 'Omar' })
  const created = await company.owner.call(identityApi.createDevice, {
    body: { name: 'Front till', kind: 'till' },
  })
  tillId = created.device.id
  trainee = new Client(t.app, { branchId: company.branchId })
  const paired = await trainee.call(identityApi.pairDevice, { body: { code: created.pairingCode } })
  trainee.deviceToken = paired.deviceToken
  trainee.token = (
    await trainee.call(identityApi.pinLogin, { body: { userId: manager.userId, pin: '9753' } })
  ).token

  // One real sale first: the venue is selling.
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
  const real = await company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  const full = await company.owner.call(orderingApi.addLines, {
    params: { id: real.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
  })
  const checkId = full.checks[0]?.id ?? ''
  const due = (await company.owner.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
  await company.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method: 'cash', amountFils: due },
  })
  await settle()
  printer.pages.length = 0
})
afterAll(async () => {
  printer.close()
  bridge.close()
  await t.close()
})

async function settle() {
  await t.drainEvents()
  await bridge.work()
}

/** What is in every table of the system, as one fingerprint each. */
async function everything(): Promise<Record<string, string>> {
  const names = await withSystem(t.app.services.db, async (tx) => {
    const { rows } = await sql<{ name: string }>`
      select schemaname || '.' || tablename as name from pg_tables
      where schemaname not in ('pg_catalog', 'information_schema', 'platform', 'public', 'ordering')
      order by 1`.execute(tx)
    return rows.map((r) => r.name)
  })
  const found: Record<string, string> = {}
  for (const name of names) {
    const { rows } = await withSystem(t.app.services.db, (tx) =>
      sql<{ print: string }>`
        select count(*) || ':' || coalesce(md5(string_agg(to_jsonb(x)::text, ',' order by to_jsonb(x)::text)), '')
        as print from ${sql.table(name)} x`.execute(tx),
    )
    found[name] = rows[0]?.print ?? ''
  }
  return found
}

/** Signing in, the customer screen and screens saying they are awake change with any use of a till. */
const ALWAYS_MOVING = ['identity.device', 'identity.login_attempt', 'identity.approval', 'devices.display']

describe('a practice evening', () => {
  it('leaves no trace in reports, stock, books or alerts, and nothing on paper', async () => {
    const owner = company.owner
    const figures = () => owner.call(insightsApi.home, { query: {} })
    const before = await everything()
    const figuresBefore = await figures()

    await trainee.call(orderingApi.startPractice, { body: {} })
    const order = await trainee.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1], covers: 2 },
    })
    // A trainee is asked for the ID like anybody else; the answer stays out of the compliance log.
    await trainee.call(orderingApi.idCheck, {
      params: { id: order.id },
      body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
    })
    const sent = await trainee.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        lines: [
          { menuItemId: menu.items.latte, qty: 2_000 },
          { menuItemId: menu.items.mojito, qty: 1_000 },
          { menuItemId: menu.items.latte, qty: 1_000, course: 2 },
        ],
        send: true,
        holdCourses: [2],
      },
    })
    await trainee.call(orderingApi.fire, { params: { id: order.id }, body: { course: 2 } })
    await trainee.call(orderingApi.cancelLine, {
      params: { id: sent.lines[1]?.id ?? '' },
      body: { reason: 'Guest changed their mind', made: true },
    })
    await trainee.call(orderingApi.addDiscount, {
      params: { id: order.id },
      body: { kind: 'percent', value: 1_000, reason: 'Offer' },
    })
    const checkId = (await trainee.call(orderingApi.order, { params: { id: order.id } })).checks[0]?.id ?? ''
    await trainee.call(orderingApi.printBill, { params: { id: checkId } })
    await trainee.call(devicesApi.showOnDisplay, {
      params: { till: tillId },
      body: { mode: 'pay', lines: [], totalFils: 100 },
    })
    const shown = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('devices.display').select('snapshot').executeTakeFirstOrThrow(),
    )
    expect(shown.snapshot).toMatchObject({ practice: true })
    const pay = await trainee.call(paymentsApi.check, { params: { id: checkId } })
    await trainee.call(paymentsApi.startCard, {
      params: { id: checkId },
      body: { paymentId: id(), amountFils: 500, tipFils: 0 },
    })
    const rest = (await trainee.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
    await trainee.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: id(), method: 'cash', amountFils: rest },
    })
    expect(pay.practice).toBe(true)
    await expect(trainee.call(nightlifeApi.openTab, { body: { name: 'Sam' } })).rejects.toMatchObject({
      code: 'practice_not_here',
    })
    await settle()
    t.clock.advance({ minutes: 10 })
    await t.app.worker.runDueSchedules()
    await settle()
    await trainee.call(orderingApi.stopPractice, { body: {} })
    await settle()

    expect(printer.pages).toEqual([])
    expect(await figures()).toEqual(figuresBefore)
    const after = await everything()
    const changed = Object.keys(after).filter(
      (name) => after[name] !== before[name] && !ALWAYS_MOVING.includes(name),
    )
    expect(changed).toEqual([])
    // The owner is told twice: that it started, and what was made in it.
    const alerts = await owner.call(identityApi.listNotifications, { query: {} })
    expect(
      alerts.items
        .map((n) => n.kind)
        .filter((kind) => kind.startsWith('ordering.'))
        .sort(),
    ).toEqual(['ordering.practice_ended', 'ordering.practice_started'])
  })
})
