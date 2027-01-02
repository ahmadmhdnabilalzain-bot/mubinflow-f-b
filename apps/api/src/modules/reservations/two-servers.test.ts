import { reservationsApi as api, BookingRules, floorApi, identityApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { sendDueReminders } from './application/reminders.ts'
import { signCall } from './domain/channel-signature.ts'
import { manageLink } from './index.ts'

const TOMORROW = '2027-01-02'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The host stand, talking to the server in the venue. */
let host: Client
beforeAll(async () => {
  servers = await createTwoServers()
  const { company } = servers
  await company.owner.call(floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] },
  })
  await company.owner.call(api.saveRules, { body: BookingRules.parse({ online: true, reminderHours: [24] }) })
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  host = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
}, 30_000)
afterAll(() => servers.close())

const party = (time: string, name: string) => ({ date: TOMORROW, time, partySize: 2, name })
const onThePage = (time: string, name: string, phone: string) =>
  servers.cloud.anonymous().call(api.onlineBook, {
    params: { branchId: servers.company.branchId },
    body: { ...party(time, name), phone, language: 'en', requestKey: crypto.randomUUID() },
  })
const theDay = async () => (await host.call(api.day, { query: { date: TOMORROW } })).reservations
const find = async (name: string) => (await theDay()).find((r) => r.name === name)
const inCloud = (name: string) =>
  servers.cloud.as(servers.company, (ctx) =>
    ctx.tx
      .selectFrom('reservations.reservation')
      .selectAll()
      .where('name', '=', name)
      .executeTakeFirstOrThrow(),
  )
const announced = (t: TestApp) =>
  t.as(servers.company, (ctx) =>
    ctx.tx
      .selectFrom('platform.event')
      .select('id')
      .where('type', '=', 'reservations.reminder_due')
      .execute(),
  )

describe('bookings with a server in the venue', () => {
  it('keeps every guest when both sides gave away the same table while the line was down', async () => {
    await servers.unplug()
    const onThePhone = await host.call(api.book, { body: party('20:00', 'Omar') })
    await onThePage('20:00', 'Aisha', '0501111111')
    // At lunch the venue fills both tables, and the page sells one of them again.
    await host.call(api.book, { body: party('13:00', 'Lunch one') })
    await host.call(api.book, { body: party('13:00', 'Lunch two') })
    await onThePage('13:00', 'Maha', '0502222222')
    expect((await inCloud('Aisha')).tableIds).toEqual(onThePhone.tableIds)

    servers.cable.plugIn()
    await servers.settled()
    await until('Aisha to get another table', async () => {
      const [omar, aisha] = [await find('Omar'), await find('Aisha')]
      return aisha?.tableIds.length === 1 && aisha.tableIds[0] !== omar?.tableIds[0]
    })
    await until('the host to hear about Maha', async () => (await find('Maha'))?.overbooked === true)
    expect(await find('Maha')).toMatchObject({ status: 'booked', tableIds: [] })
    const { items } = await host.call(identityApi.listNotifications, { query: {} })
    expect(items.filter((n) => n.kind === 'reservations.no_table_left')).toMatchObject([
      { severity: 'critical', params: { name: 'Maha', party: 2 }, link: `/host?date=${TOMORROW}` },
    ])
    await until('the cloud to know the new table', async () => {
      const aisha = await find('Aisha')
      return (await inCloud('Aisha')).tableIds[0] === aisha?.tableIds[0]
    })
  }, 30_000)

  it('gives guests links that open in the cloud, also when the venue made the booking', async () => {
    const booking = await find('Omar')
    const link = await servers.venue.as(servers.company, (ctx) => manageLink(ctx, booking?.id ?? ''))
    expect(link.startsWith(`${servers.cable.url}/book/manage/`)).toBe(true)
    const token = link.split('/').at(-1) ?? ''
    await expect(servers.cloud.anonymous().call(api.myBooking, { params: { token } })).resolves.toMatchObject(
      { name: 'Omar' },
    )
    const cards = await host.call(floorApi.qrCards)
    expect(cards.every((c) => c.url.startsWith(`${servers.cable.url}/t/`))).toBe(true)
  })

  it('sends reminders from the cloud without touching the booking, which the venue may be changing', async () => {
    const before = await inCloud('Omar')
    for (const t of [servers.cloud, servers.venue]) t.clock.set('2027-01-01T16:30:00Z')
    const run = () => servers.cloud.as({ companyId: servers.company.companyId }, sendDueReminders)
    await run()
    await run()
    const due = await announced(servers.cloud)
    expect(due.length).toBeGreaterThanOrEqual(2)
    expect(await inCloud('Omar')).toEqual(before)
  })
})

describe('deposits with a server in the venue', () => {
  const DAY = '2027-01-03'
  const inStep = (what: string, check: () => Promise<boolean>) => until(what, check, 20_000)

  it('are paid in the cloud, written down at the venue, and the fee is kept there', async () => {
    const { company, cloud, venue } = servers
    await useTestGateway(company)
    await company.owner.call(api.saveRules, {
      body: BookingRules.parse({
        online: true,
        deposits: [
          { minParty: 2, depositPerGuestFils: 5_000, noShowFeePerGuestFils: 4_000, lateCancelHours: 24 },
        ],
      }),
    })
    await servers.settled()
    const guest = cloud.anonymous()
    const { token } = await guest.call(api.onlineBook, {
      params: { branchId: company.branchId },
      body: {
        ...party('20:00', 'Deposit'),
        date: DAY,
        phone: '0503333333',
        language: 'en',
        requestKey: crypto.randomUUID(),
      },
    })
    await servers.settled()
    const { payUrl } = await guest.call(api.myDeposit, { params: { token } })
    await payOnline(cloud, payUrl)
    const mine = () => guest.call(api.myBooking, { params: { token } })
    await inStep(
      'the cloud to hear the venue has the money',
      async () => (await mine()).depositPaidFils === 10_000,
    )

    const here = () => host.call(api.day, { query: { date: DAY } })
    const booking = (await here()).reservations.find((r) => r.name === 'Deposit')
    expect(booking).toMatchObject({ depositPaidFils: 10_000 })
    venue.clock.set('2027-01-03T18:00:00Z')
    cloud.clock.set('2027-01-03T18:00:00Z')
    await host.call(api.setStatus, { params: { id: booking?.id as string }, body: { action: 'no_show' } })
    await inStep('the fee to be kept', async () => (await mine()).depositPaidFils === 8_000)
    await servers.settled()
    const invoices = await company.owner.call(taxApi.listInvoices, { query: {} })
    expect(invoices.items).toMatchObject([{ totalFils: 8_000 }])
  }, 60_000)
})

describe('a deposit paid while the venue is cut off', () => {
  it('is not asked for a second time by the cloud, which cannot write the money down', async () => {
    const { company, cloud } = servers
    await servers.settled()
    const guest = cloud.anonymous()
    const { token } = await guest.call(api.onlineBook, {
      params: { branchId: company.branchId },
      body: {
        ...party('18:00', 'Cut off'),
        date: '2027-01-08',
        phone: '0504444444',
        language: 'en',
        requestKey: crypto.randomUUID(),
      },
    })
    await servers.settled()
    await servers.unplug()
    const { payUrl } = await guest.call(api.myDeposit, { params: { token } })
    await payOnline(cloud, payUrl)
    cloud.clock.advance({ minutes: 40 })
    await expect(guest.call(api.myDeposit, { params: { token } })).rejects.toMatchObject({
      code: 'payment_waiting',
    })
    // Only the deposit of the booking before this one: nothing was written for this one while apart.
    const written = await cloud.as(company, (ctx) =>
      ctx.tx.selectFrom('payments.payment').select('id').where('purpose', '=', 'deposit').execute(),
    )
    const before = written.length
    servers.cable.plugIn()
    await servers.settled()
    await until('the venue to write the money down', async () => {
      const mine = await guest.call(api.myBooking, { params: { token } })
      return mine.depositPaidFils === 10_000
    })
    expect(before).toBe(1)
  }, 60_000)
})

describe('a booking site and a venue with its own server', () => {
  it('books through the cloud, and the host at the venue sees where it came from', async () => {
    const { cloud, venue, company } = servers
    await servers.settled()
    const channelId = crypto.randomUUID()
    const { secret } = await company.owner.call(api.saveChannel, {
      params: { id: channelId },
      body: { name: 'Table Finder', kind: 'partner', enabled: true },
    })
    await servers.settled()
    const body = JSON.stringify({
      ref: 'TF-9',
      date: '2027-01-12',
      time: '19:00',
      partySize: 2,
      name: 'From outside',
      phone: '0507777777',
    })
    const call = (t: TestApp) =>
      t.app.http.inject({
        method: 'POST',
        url: `/api/reservations/channel/${channelId}/book`,
        headers: {
          'content-type': 'application/json',
          ...signCall(secret ?? '', 'book', body, t.clock.now()),
        },
        payload: body,
      })
    // Guests and partners reach the cloud only.
    expect((await call(venue)).statusCode).toBe(404)
    expect((await call(cloud)).statusCode).toBe(200)
    await until('the venue to have the booking', async () => {
      const day = await host.call(api.day, { query: { date: '2027-01-12' } })
      return day.reservations.some((r) => r.channelName === 'Table Finder')
    })
  }, 60_000)
})

describe('picking a table with a server in the venue', () => {
  const branchId = () => servers.company.branchId
  const guest = () => servers.cloud.anonymous()
  const slot = { date: '2027-01-09', time: '20:00', partySize: 2 }
  const plan = () => guest().call(api.onlinePlan, { params: { branchId: branchId() }, query: slot })

  it('sends a guest’s hold to the venue, and gives two guests two tables after a cut line', async () => {
    for (const side of [servers.cloud, servers.venue]) side.clock.set('2027-01-03T19:00:00Z')
    servers.cable.plugIn()
    await servers.settled()
    const [first, second] = (await plan()).tables
    if (!first || !second) throw new Error('no tables')
    const held = await guest().call(api.onlineHold, {
      params: { branchId: branchId() },
      body: { ...slot, tableId: first.id },
    })
    await until('the venue to hear of the hold', () =>
      servers.venue.as(servers.company, async (ctx) => {
        return (await ctx.tx.selectFrom('reservations.hold').select('id').execute()).length === 1
      }),
    )
    await expect(
      host.call(api.book, { body: { ...slot, name: 'At the door', tableIds: [first.id] } }),
    ).rejects.toMatchObject({ code: 'table_taken' })

    await servers.unplug()
    // The venue cannot hear of the booking, and gives the same table away itself.
    await guest().call(api.onlineBook, {
      params: { branchId: branchId() },
      body: {
        ...slot,
        tableId: first.id,
        holdKey: held.holdKey,
        name: 'Online',
        phone: '0503333333',
        language: 'en',
        requestKey: crypto.randomUUID(),
      },
    })
    servers.cloud.clock.advance({ minutes: 20 })
    servers.venue.clock.advance({ minutes: 20 })
    await host.call(api.book, { body: { ...slot, name: 'Phoned', tableIds: [first.id] } })
    servers.cable.plugIn()
    await servers.settled()
    await until('the two to sit at two tables', async () => {
      const all = (await host.call(api.day, { query: { date: slot.date } })).reservations
      const tables = all.filter((r) => ['Online', 'Phoned'].includes(r.name)).flatMap((r) => r.tableIds)
      return tables.length === 2 && new Set(tables).size === 2
    })
  })
})
