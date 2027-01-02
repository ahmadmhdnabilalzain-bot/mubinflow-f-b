import { complianceApi as api, finesApi, identityApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { createTwoServers, everything, until } from '../../../test/two-servers.ts'
import { setUpCompliance } from './index.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The kitchen tablet, talking to the server in the venue. */
let kitchen: Client
let secondBranch: string
const fridge = crypto.randomUUID()

const itemsIn = (t: TestApp) =>
  t.as(servers.company, (ctx) =>
    ctx.tx
      .selectFrom('compliance.item')
      .select('id')
      .where('branchId', '=', servers.company.branchId)
      .execute(),
  )

beforeAll(async () => {
  servers = await createTwoServers()
  const { company, cloud } = servers
  await until('the branch to get its list', async () => (await itemsIn(cloud)).length > 0)
  await company.owner.call(api.saveEquipment, {
    params: { id: fridge },
    body: { kind: 'fridge', name: 'Walk-in' },
  })
  secondBranch = (
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
  ).id
  await until('the second branch to get its list', async () => {
    const rows = await cloud.as(company, (ctx) =>
      ctx.tx.selectFrom('compliance.item').select('id').where('branchId', '=', secondBranch).execute(),
    )
    return rows.length > 0
  })
  // The same lot of chicken reaches both branches.
  for (const branchId of [company.branchId, secondBranch]) {
    await cloud.as({ companyId: company.companyId, branchId }, (ctx) =>
      ctx.emit('purchasing.goods_received', {
        receiptId: crypto.randomUUID(),
        supplierId: '0190b6a0-0000-7000-8000-000000000001',
        supplierName: 'Fresh Farms',
        receivedOn: '2027-01-01',
        valueFils: 10_000,
        lines: [
          {
            ingredientId: '0190b6a0-0000-7000-8000-000000000002',
            ingredientName: 'Chicken',
            batchId: null,
            batchCode: 'LOT-7',
            qty: 5_000_000,
            expiresOn: '2027-01-05',
            temperatureTenthC: 30,
            storage: 'chilled',
          },
        ],
      }),
    )
  }
  await until('both deliveries to be noted', async () => {
    const rows = await cloud.as(company, (ctx) =>
      ctx.tx.selectFrom('compliance.batch').select('id').execute(),
    )
    return rows.length === 2
  })
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  kitchen = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
}, 30_000)
afterAll(() => servers.close())

const clocks = (iso: string) => {
  for (const t of [servers.cloud, servers.venue]) t.clock.set(iso)
}
const rowsOf = async (t: TestApp, table: 'safetyLog' | 'incident' | 'jobRun') =>
  t.as(servers.company, async (ctx) => {
    const name = table === 'safetyLog' ? 'compliance.safety_log' : `compliance.${table}`
    const { rows } = await sql<{ id: string }>`select id from ${sql.table(name)} order by id`.execute(ctx.tx)
    return rows.map((r) => r.id)
  })
const alerts = async (client: Client, kind: string) =>
  (await client.call(identityApi.listNotifications, { query: {} })).items.filter((n) => n.kind === kind)
const compliance = async (t: TestApp) =>
  Object.fromEntries(
    Object.entries(await everything(t, servers.company)).filter(([name]) => name.startsWith('compliance.')),
  )

describe('compliance with a server in the venue', () => {
  it('runs a whole day of checks offline, warns at the venue and gives the cloud everything once', async () => {
    await servers.unplug()

    // 12:00 in Dubai: a warm fridge, a delivery reading, an incident and the trade licence on file.
    const warm = await kitchen.call(api.record, {
      body: { kind: 'fridge', equipmentId: fridge, tempTenthC: 90, correctiveAction: 'Moved the food' },
    })
    await kitchen.call(api.record, {
      body: { kind: 'fridge', equipmentId: fridge, tempTenthC: 30, recheckOf: warm.id },
    })
    await kitchen.call(api.reportIncident, {
      body: { kind: 'complaint', happenedAt: '2027-01-01T08:00:00.000Z', summary: 'Cold soup' },
    })
    const licence = (await kitchen.call(api.overview)).items.find((i) => i.ruleKey === 'trade_licence_dxb')
    await kitchen.call(api.addRecord, {
      params: { id: licence?.id ?? '' },
      body: { number: 'TL-1', issuedOn: '2026-06-01', expiresOn: '2027-06-01', fileIds: [] },
    })
    const day = await kitchen.call(api.today)
    const due = day.tasks.find((x) => x.equipmentId === fridge && x.status !== 'done' && x.dueAt)
    expect(due).toBeDefined()

    // Nobody reads the fridge in the afternoon. The venue says so itself, once.
    clocks('2027-01-01T16:00:00Z')
    await servers.venue.app.worker.runDueSchedules()
    await servers.venue.app.worker.runDueSchedules()
    expect(await alerts(kitchen, 'compliance.checks_missed')).toHaveLength(1)
    const { missed } = await kitchen.call(api.records, { query: { from: '2027-01-01', to: '2027-01-01' } })
    expect(missed.length).toBeGreaterThan(0)

    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to have the records', async () => {
      const [here, there] = [
        await rowsOf(servers.cloud, 'safetyLog'),
        await rowsOf(servers.venue, 'safetyLog'),
      ]
      return here.length === 2 && there.length === 2
    })
    expect(await compliance(servers.cloud)).toMatchObject({
      'compliance.safety_log': expect.arrayContaining([expect.objectContaining({ id: warm.id })]),
    })
    expect(await rowsOf(servers.cloud, 'incident')).toEqual(await rowsOf(servers.venue, 'incident'))
    const ofBranch = (all: Record<string, unknown[]>) =>
      Object.fromEntries(
        Object.entries(all).map(([name, rows]) => [
          name,
          rows.filter((r) => (r as { branch_id: string }).branch_id === servers.company.branchId),
        ]),
      )
    await until('both servers to hold the same', async () => {
      const [here, there] = [
        ofBranch(await compliance(servers.cloud)),
        ofBranch(await compliance(servers.venue)),
      ]
      return JSON.stringify(here) === JSON.stringify(there)
    })
    const waiting = await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx.selectFrom('platform.syncWaiting').select('id').execute(),
    )
    expect(waiting).toEqual([])
    // Nothing of the other branch is on the venue's computer.
    const atVenue = Object.values(await compliance(servers.venue)).flat() as { branch_id: string }[]
    expect(atVenue.filter((r) => r.branch_id !== servers.company.branchId)).toEqual([])
    // The group calendar at the venue lists what it holds, and the cloud has every branch.
    const listed = async (who: Client) =>
      new Set((await who.call(api.groupCalendar)).items.map((i) => i.branchId)).size
    expect(await listed(kitchen)).toBe(1)
    expect(await listed(servers.company.owner)).toBe(2)
    expect(await alerts(servers.company.owner, 'compliance.checks_missed')).toHaveLength(1)

    // Both may bring the list up to date. It stays one list.
    const before = await itemsIn(servers.venue)
    await servers.venue.as(servers.company, (ctx) => setUpCompliance(ctx, servers.company.branchId))
    await servers.cloud.as(servers.company, (ctx) => setUpCompliance(ctx, servers.company.branchId))
    expect(await itemsIn(servers.venue)).toHaveLength(before.length)
    expect(await itemsIn(servers.cloud)).toHaveLength(before.length)
  }, 60_000)

  it('pays a fine at the venue without a line, and the books have it once in the cloud', async () => {
    await servers.unplug()
    const { id } = await kitchen.call(finesApi.add, {
      body: {
        authority: 'Dubai Municipality',
        reference: 'FN-7',
        category: 'food_safety',
        what: 'No lids',
        issuedOn: '2027-01-01',
        amountFils: 100_000,
        payBy: '2027-02-01',
      },
    })
    await kitchen.call(finesApi.step, {
      params: { id },
      body: { kind: 'paid', on: '2027-01-01', amountFils: 100_000, paidFrom: 'petty_cash' },
    })
    await servers.venue.drainEvents()
    servers.cable.plugIn()
    await servers.settled()
    const booked = (t: TestApp) =>
      t.as(servers.company, (ctx) =>
        ctx.tx.selectFrom('ledger.entry').select('id').where('sourceType', '=', 'fine').execute(),
      )
    await until('the cloud to have the entry', async () => (await booked(servers.cloud)).length === 1)
    expect((await servers.company.owner.call(finesApi.book)).fines).toMatchObject([
      { id, status: 'paid', amountFils: 100_000 },
    ])
    await expect(
      servers.company.owner.call(finesApi.step, {
        params: { id },
        body: { kind: 'paid', on: '2027-01-01', amountFils: 100_000, paidFrom: 'bank' },
      }),
    ).rejects.toMatchObject({ code: 'fine_not_open' })
    expect(await booked(servers.cloud)).toHaveLength(1)
  }, 60_000)

  it('blocks a recalled lot in the other branches once the venue’s block arrives', async () => {
    const [chicken] = await kitchen.call(api.batches, { query: {} })
    await servers.unplug()
    await kitchen.call(api.blockBatch, {
      params: { id: chicken?.id ?? '' },
      body: { reason: 'Supplier recall' },
    })
    servers.cable.plugIn()
    await servers.settled()
    await until('the other branch to be blocked', async () => {
      const recalls = await servers.cloud.as(servers.company, (ctx) =>
        ctx.tx.selectFrom('compliance.recall').select('branchId').execute(),
      )
      return recalls.length === 2 && recalls.some((r) => r.branchId === secondBranch)
    })
    const stock = await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx
        .selectFrom('platform.event')
        .select('branchId')
        .where('type', '=', 'compliance.batch_blocked')
        .execute(),
    )
    expect(stock.map((e) => e.branchId)).toEqual([secondBranch])
  }, 60_000)

  it('asks the venue for the alcohol licence once the cloud says it may serve alcohol', async () => {
    const owner = servers.company.owner
    const { branches } = await owner.call(identityApi.me)
    const branch = branches.find((b) => b.id === servers.company.branchId)
    await owner.call(identityApi.updateBranch, {
      params: { id: servers.company.branchId },
      body: { ...(branch as NonNullable<typeof branch>), alcoholLicensed: true },
    })
    await servers.settled()
    await until('both lists to ask for it', async () => {
      const lists = await Promise.all([owner.call(api.overview), kitchen.call(api.overview)])
      return lists.every((l) => l.items.some((i) => i.ruleKey === 'alcohol_licence_dxb'))
    })
  })

  it('carries the plan, the visits and a sealed illness report from the venue to the cloud', async () => {
    await servers.unplug()
    await kitchen.call(api.addContractorVisit, {
      body: { kind: 'pest', contractor: 'Gulf Pest', visitedOn: '2027-01-01', fileIds: [] },
    })
    await kitchen.call(api.startHaccp, { body: { language: 'en' } })
    await kitchen.call(api.addIllness, {
      body: { person: 'Ravi', symptoms: 'Fever', reportedOn: '2027-01-01', action: 'excluded' },
    })
    servers.cable.plugIn()
    await servers.settled()
    const owner = servers.company.owner
    await until('the cloud to have them', async () => (await owner.call(api.illnesses)).length === 1)
    expect(await owner.call(api.illnesses)).toMatchObject([{ person: 'Ravi', symptoms: 'Fever' }])
    await until('the visit to arrive', async () => (await owner.call(api.contractorVisits)).length === 1)
    await until('the plan to arrive', async () => (await owner.call(api.haccp)).steps.length > 0)
    expect((await owner.call(api.haccp)).steps).toEqual((await kitchen.call(api.haccp)).steps)
  }, 60_000)
})
