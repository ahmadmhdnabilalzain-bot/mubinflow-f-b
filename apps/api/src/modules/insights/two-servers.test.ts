import {
  energyApi,
  identityApi,
  insightsApi,
  orderingApi,
  paymentsApi,
  type ReportKind,
  stockApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
let venue: Client
let office: Client

const DAY = '2027-01-01'
const report = (who: Client, kind: ReportKind) =>
  who.call(insightsApi.report, {
    params: { report: kind },
    query: { from: DAY, to: DAY, branchId: servers.company.branchId },
  })

beforeAll(async () => {
  servers = await createTwoServers()
  const { company, menu } = servers
  office = company.owner
  await giveTrn(company)
  const flour = newId()
  await office.call(stockApi.saveIngredient, {
    params: { id: flour },
    body: { name: 'Flour', category: 'dry', baseUnit: 'g' },
  })
  await office.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.margherita },
    body: { outputQty: 1_000, lines: [{ ingredientId: flour, qty: 200_000 }] },
  })
  await servers.cloud.drainEvents()
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  venue = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
}, 60_000)
afterAll(() => servers.close())

describe('figures with a server in the venue', () => {
  it('has the evening sold without internet in the cloud, once', async () => {
    const { company, menu } = servers
    await servers.unplug()
    await venue.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    const order = await counterOrder(venue, [
      { menuItemId: menu.items.margherita, qty: 2_000 },
      { menuItemId: menu.items.latte, qty: 1_000 },
    ])
    await venue.call(orderingApi.printBill, { params: { id: order.checkId } })
    const latte = order.order.lines.find((l) => l.name === 'Latte')
    await venue.call(orderingApi.cancelLine, {
      params: { id: latte?.id as string },
      body: { reason: 'Wrong', made: true },
    })
    const due = (await venue.call(paymentsApi.check, { params: { id: order.checkId } })).cashDueFils
    await venue.call(paymentsApi.pay, {
      params: { id: order.checkId },
      body: { paymentId: newId(), method: 'cash', amountFils: due },
    })
    await servers.venue.drainEvents()

    const atTheVenue = {
      days: await report(venue, 'days'),
      methods: await report(venue, 'methods'),
      voids: await report(venue, 'voids'),
      dishes: await report(venue, 'profit_dishes'),
    }
    expect(atTheVenue.days.rows).toHaveLength(1)
    expect(atTheVenue.voids.rows).toHaveLength(1)

    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to have the figures', async () => {
      await servers.cloud.drainEvents()
      return (
        (await report(office, 'voids')).rows.length === 1 && (await report(office, 'days')).rows.length === 1
      )
    })
    await until('the cloud to have the cost', async () => {
      await servers.cloud.drainEvents()
      const cloudCost = (await report(office, 'profit_dishes')).totals
      // Only the cloud keeps the books, so only it adds net profit: the columns both have must agree.
      const both = atTheVenue.dishes.totals.length
      return JSON.stringify(cloudCost.slice(0, both)) === JSON.stringify(atTheVenue.dishes.totals)
    })
    expect(await report(office, 'days')).toEqual(atTheVenue.days)
    expect(await report(office, 'methods')).toEqual(atTheVenue.methods)
    expect(await report(office, 'voids')).toEqual(atTheVenue.voids)

    // Told once, where it happened, and nothing is left waiting on the way up.
    const said = async () =>
      (await office.call(identityApi.listNotifications, { query: {} })).items.filter(
        (n) => n.kind === 'insights.void_after_bill',
      )
    await until('the alert to travel', async () => (await said()).length === 1)
    const waiting = await servers.cloud.as(company, (ctx) =>
      ctx.tx.selectFrom('platform.syncWaiting').select('id').execute(),
    )
    expect(waiting).toEqual([])
  })

  it('brings an alert rule changed in the office down to the venue', async () => {
    await office.call(insightsApi.saveAlertRule, {
      params: { kind: 'cash_short' },
      body: { enabled: true, threshold: 7_500, userId: null },
    })
    await servers.settled()
    await until('the venue to have the rule', async () =>
      (await venue.call(insightsApi.alertSettings)).rules.some(
        (r) => r.kind === 'cash_short' && r.threshold === 7_500,
      ),
    )
  })

  it('takes a change noted at the venue to the office, and the office’s down to the venue', async () => {
    const here = newId()
    const there = newId()
    const note = { kind: 'hours' as const, title: 'Open from 8', day: DAY }
    await venue.call(insightsApi.noteChange, {
      params: { id: here },
      body: { ...note, branchId: servers.company.branchId },
    })
    await office.call(insightsApi.noteChange, { params: { id: there }, body: { ...note, branchId: null } })
    await servers.settled()
    const ids = async (who: Client) =>
      (await who.call(insightsApi.changes, { query: {} })).map((c) => c.noteId).sort()
    await until('both to have both', async () => (await ids(office)).length === 2)
    await until('the venue too', async () => (await ids(venue)).length === 2)
    expect(await ids(venue)).toEqual([here, there].sort())
  })

  it('is told by the cloud when the venue server stops calling', async () => {
    await servers.unplug()
    servers.cloud.clock.advance({ minutes: 30 })
    await servers.cloud.app.worker.runDueSchedules()
    await servers.cloud.drainEvents()
    const said = (await office.call(identityApi.listNotifications, { query: {} })).items.filter(
      (n) => n.kind === 'insights.server_offline',
    )
    expect(said).toHaveLength(1)
    expect(said[0]?.params).toMatchObject({ name: 'Back office PC' })
    servers.cable.plugIn()
    await servers.settled()
  })

  it('names the branch the cloud has not heard from, and since when, and says on the venue what it holds', async () => {
    const { company } = servers
    const heard = { here: null, cloudUrl: null, missing: [] }
    expect(await office.call(insightsApi.reach)).toEqual(heard)
    await servers.unplug()
    servers.cloud.clock.advance({ minutes: 10 })
    const away = await office.call(insightsApi.reach)
    expect(away.missing).toEqual([expect.objectContaining({ branchId: company.branchId })])
    expect(Date.parse(away.missing[0]?.since as string)).toBeLessThan(servers.cloud.clock.now().getTime())
    // The venue holds one branch and says which, and where the others are.
    expect(await venue.call(insightsApi.reach)).toEqual({
      here: company.branchId,
      cloudUrl: servers.cable.url,
      missing: [],
    })
    servers.cable.plugIn()
    await servers.settled()
    expect(await office.call(insightsApi.reach)).toEqual(heard)
  })

  it('says at closing time that a day is not in, instead of saying nothing', async () => {
    await servers.unplug()
    // Six in the morning in the UAE, an hour after the branch closes.
    servers.cloud.clock.set('2027-01-03T02:00:00Z')
    await servers.cloud.app.worker.runDueSchedules()
    await servers.cloud.app.worker.runDueSchedules()
    await servers.cloud.drainEvents()
    const said = (await office.call(identityApi.listNotifications, { query: {} })).items.filter(
      (n) => n.kind === 'insights.summary_missing',
    )
    expect(said).toHaveLength(1)
    expect(said[0]?.params).toMatchObject({ day: '2027-01-02' })
    servers.cable.plugIn()
    await servers.settled()
  })
})

describe('meter readings with a server in the venue', () => {
  it('are taken at the venue with the line down, and the cloud then has them', async () => {
    await servers.unplug()
    await venue.call(energyApi.readMeter, {
      params: { id: newId() },
      body: { utility: 'electricity', valueMilli: 12_000, moment: 'closing' },
    })
    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to have the reading', async () => {
      await servers.cloud.drainEvents()
      const board = await office.call(energyApi.board, { branchId: servers.company.branchId } as never)
      return board.readings[0]?.valueMilli === 12_000
    })
  })
})
