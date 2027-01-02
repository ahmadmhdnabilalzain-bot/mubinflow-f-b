import { reservationsApi as api, BookingRules, type EventName, floorApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { unzip } from '../../../test/wallet-zip.ts'
import { sendDueReminders } from './application/reminders.ts'
import { availability, book, cancel, change, manageLink } from './index.ts'

// The test clock starts on Friday 1 January 2027, 12:00 in Dubai.
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const TODAY = '2027-01-01'
const TOMORROW = '2027-01-02'

async function venue(tableCount = 2, seats = 4) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  await company.owner.call(floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: tableCount, seats }] },
  })
  const tables = await company.owner.call(floorApi.listTables)
  return Object.assign(company, { tables: tables.map((x) => x.id) })
}

const party = (extra: object = {}) => ({
  date: TOMORROW,
  time: '20:00',
  partySize: 2,
  name: 'Omar',
  phone: '050 123 4567',
  ...extra,
})

const rules = (company: TestCompany, extra: object) =>
  company.owner.call(api.saveRules, { body: BookingRules.parse(extra) })

const events = (company: TestCompany, type: EventName) =>
  t.as(company, (ctx) =>
    ctx.tx.selectFrom('platform.event').select('payload').where('type', '=', type).orderBy('id').execute(),
  )

describe('booking a table', () => {
  it('takes the tables one by one and refuses when the room is full', async () => {
    const v = await venue()
    const first = await v.owner.call(api.book, { body: party() })
    expect(first).toMatchObject({ status: 'booked', durationMinutes: 90, phone: '0501234567' })
    const second = await v.owner.call(api.book, { body: party({ time: '21:00' }) })
    expect(second.tableIds).not.toEqual(first.tableIds)
    await expect(v.owner.call(api.book, { body: party({ time: '21:00' }) })).rejects.toMatchObject({
      code: 'no_table_free',
    })
    // The first table is free again at 21:30.
    await expect(v.owner.call(api.book, { body: party({ time: '21:30' }) })).resolves.toMatchObject({
      tableIds: first.tableIds,
    })
    const slots = await v.owner.call(api.availability, { query: { date: TOMORROW, partySize: 2 } })
    expect(slots.find((s) => s.time === '20:00')?.free).toBe(false)
    expect(slots.find((s) => s.time === '12:00')?.free).toBe(true)
    await expect(events(v, 'reservations.booked')).resolves.toHaveLength(3)
  })

  it('never gives the last table to two people at once', async () => {
    const v = await venue(1)
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => v.owner.call(api.book, { body: party({ name: `Guest ${i}` }) })),
    )
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  })

  it('overbooks only with the permission', async () => {
    const v = await venue(1)
    await v.owner.call(api.book, { body: party() })
    const host = await t.person(v, 'host')
    await expect(host.call(api.overbook, { body: { book: party() } })).rejects.toMatchObject({ status: 403 })
    const over = await v.owner.call(api.overbook, { body: { book: party({ name: 'VIP' }) } })
    expect(over).toMatchObject({ overbooked: true, tableIds: [], status: 'booked' })
  })

  it('holds back arrivals when the quarter hour is full', async () => {
    const v = await venue(6)
    await rules(v, { coversPerQuarterHour: 6 })
    await v.owner.call(api.book, { body: party({ partySize: 4 }) })
    await expect(v.owner.call(api.book, { body: party({ partySize: 4 }) })).rejects.toMatchObject({
      code: 'too_many_arrivals',
    })
    await expect(
      v.owner.call(api.book, { body: party({ partySize: 4, time: '20:30' }) }),
    ).resolves.toBeTruthy()
  })

  it('knows closed days, iftar sittings and deposits by party size', async () => {
    const v = await venue(3, 8)
    await rules(v, {
      closedDates: ['2027-01-03'],
      specialDays: [
        {
          name: 'Ramadan',
          from: '2027-01-05',
          to: '2027-01-06',
          periods: [{ name: 'Iftar', from: '18:00', to: '18:00', stayMinutes: 120 }],
        },
      ],
      deposits: [{ minParty: 6, depositPerGuestFils: 5000, noShowFeePerGuestFils: 10_000 }],
    })
    await expect(v.owner.call(api.book, { body: party({ date: '2027-01-03' }) })).rejects.toMatchObject({
      code: 'closed_that_day',
    })
    const iftar = await v.owner.call(api.availability, { query: { date: '2027-01-05', partySize: 2 } })
    expect(iftar.map((s) => s.time)).toEqual(['18:00'])
    const big = await v.owner.call(api.book, {
      body: party({ date: '2027-01-05', time: '18:00', partySize: 6 }),
    })
    expect(big).toMatchObject({ durationMinutes: 120, depositFils: 30_000, noShowFeeFils: 60_000 })
  })

  it('keeps a booking after midnight on the night it belongs to', async () => {
    const v = await venue()
    await rules(v, { periods: [{ name: 'Late', from: '22:00', to: '01:00' }] })
    const late = await v.owner.call(api.book, { body: party({ time: '00:30' }) })
    expect(late).toMatchObject({ businessDay: TOMORROW, at: '2027-01-02T20:30:00.000Z' })
  })

  it('moves a booking and refuses a taken table', async () => {
    const v = await venue()
    const a = await v.owner.call(api.book, { body: party() })
    const b = await v.owner.call(api.book, { body: party() })
    await expect(
      v.owner.call(api.change, { params: { id: b.id }, body: { tableIds: a.tableIds } }),
    ).rejects.toMatchObject({ code: 'table_taken' })
    const moved = await v.owner.call(api.change, {
      params: { id: b.id },
      body: { time: '22:00', tableIds: a.tableIds },
    })
    expect(moved).toMatchObject({ at: '2027-01-02T18:00:00.000Z', tableIds: a.tableIds })
    await expect(events(v, 'reservations.changed')).resolves.toHaveLength(1)
  })
})

describe('the day at the door', () => {
  it('goes from arrived to seated to gone, and announces the arrival once', async () => {
    const v = await venue()
    const r = await v.owner.call(api.book, { body: party({ date: TODAY, time: '12:30' }) })
    const step = (action: 'arrive' | 'seat' | 'cancel') =>
      v.owner.call(api.setStatus, { params: { id: r.id }, body: { action } })
    await step('arrive')
    await step('arrive')
    await expect(step('seat')).resolves.toMatchObject({ status: 'seated' })
    await expect(events(v, 'reservations.arrived')).resolves.toHaveLength(1)
    await expect(step('cancel')).rejects.toMatchObject({ code: 'wrong_step' })
    const day = await v.owner.call(api.day, { query: {} })
    expect(day.occupied).toEqual([expect.objectContaining({ tableId: r.tableIds[0], reservationId: r.id })])
  })

  it('does not seat two parties on one table', async () => {
    const v = await venue()
    const first = await v.owner.call(api.walkIn, { body: { partySize: 2 } })
    const later = await v.owner.call(api.book, { body: party({ date: TODAY, time: '18:00' }) })
    await expect(
      v.owner.call(api.setStatus, {
        params: { id: later.id },
        body: { action: 'seat', tableIds: first.tableIds },
      }),
    ).rejects.toMatchObject({ code: 'table_taken' })
  })

  it('quotes an honest wait and says when the table is ready', async () => {
    const v = await venue(1)
    const sitting = await v.owner.call(api.walkIn, { body: { partySize: 2 } })
    const waiting = await v.owner.call(api.addToWaitlist, {
      body: { partySize: 2, name: 'Layla', phone: '+971501112222' },
    })
    expect(waiting).toMatchObject({ status: 'waiting', quotedMinutes: 90 })
    await expect(v.owner.call(api.waitQuote, { query: { partySize: 2 } })).resolves.toEqual({
      minutes: 180,
      ahead: 1,
    })
    const ready = { params: { id: waiting.id }, body: { action: 'ready' as const } }
    await expect(v.owner.call(api.setStatus, ready)).rejects.toMatchObject({ code: 'no_table_free' })
    await v.owner.call(api.setStatus, { params: { id: sitting.id }, body: { action: 'finish' } })
    await expect(v.owner.call(api.setStatus, ready)).resolves.toMatchObject({ status: 'ready' })
    await expect(events(v, 'reservations.table_ready')).resolves.toHaveLength(1)
    await expect(events(v, 'reservations.booked')).resolves.toHaveLength(0)
  })

  it('frees the table when ordering closes the order, even when told twice', async () => {
    const v = await venue(1)
    const seated = await v.owner.call(api.walkIn, { body: { partySize: 2 } })
    // Ordering opens an order by itself for a party that sat down. It is that order which gets paid.
    await t.drainEvents()
    const [own] = await events(v, 'ordering.order_opened')
    const about = {
      orderId: (own?.payload as { orderId: string } | undefined)?.orderId ?? crypto.randomUUID(),
      channel: 'waiter' as const,
      guestId: null,
      tableIds: seated.tableIds,
      businessDay: TODAY,
    }
    const emit = (name: 'ordering.order_opened' | 'ordering.order_closed') =>
      t.as(v, (ctx) =>
        name === 'ordering.order_opened'
          ? ctx.emit(name, { ...about, covers: 2 })
          : ctx.emit(name, { ...about, covers: 2, totalFils: 1000, openedAt: ctx.now.toISOString() }),
      )
    await emit('ordering.order_opened')
    await t.drainEvents()
    t.clock.advance({ hours: 1 })
    await emit('ordering.order_closed')
    await emit('ordering.order_closed')
    await t.drainEvents()
    const day = await v.owner.call(api.day, { query: {} })
    expect(day.reservations[0]).toMatchObject({ status: 'left' })
    expect(day.occupied).toEqual([])
  })

  it('does not offer a table an order is sitting at', async () => {
    const v = await venue(1)
    await t.as(v, (ctx) =>
      ctx.emit('ordering.order_opened', {
        orderId: crypto.randomUUID(),
        channel: 'waiter',
        guestId: null,
        tableIds: v.tables,
        businessDay: TODAY,
        covers: 2,
      }),
    )
    await t.drainEvents()
    await expect(v.owner.call(api.walkIn, { body: { partySize: 2 } })).rejects.toMatchObject({
      code: 'no_table_free',
    })
  })

  it('sends each reminder once, at the times the branch set', async () => {
    const v = await venue()
    await rules(v, { reminderHours: [24, 3] })
    await v.owner.call(api.book, { body: party() })
    const run = () => t.as({ companyId: v.companyId }, sendDueReminders)
    await run()
    await expect(events(v, 'reservations.reminder_due')).resolves.toHaveLength(0)
    t.clock.set('2027-01-01T17:00:00Z')
    await run()
    await run()
    await expect(events(v, 'reservations.reminder_due')).resolves.toHaveLength(1)
    t.clock.set('2027-01-02T13:30:00Z')
    await run()
    await expect(events(v, 'reservations.reminder_due')).resolves.toHaveLength(2)
  })

  it('counts no-shows by source in the report', async () => {
    const v = await venue(4)
    const a = await v.owner.call(api.book, { body: party({ date: TODAY, time: '13:00' }) })
    const b = await v.owner.call(api.book, { body: party({ date: TODAY, time: '13:00', source: 'staff' }) })
    await v.owner.call(api.setStatus, { params: { id: a.id }, body: { action: 'seat' } })
    // A no-show is only one once the booked time and its grace have passed.
    t.clock.set('2027-01-01T09:20:00Z')
    await v.owner.call(api.setStatus, { params: { id: b.id }, body: { action: 'no_show' } })
    await v.owner.call(api.walkIn, { body: { partySize: 3 } })
    // Somebody on the waiting list is not a booking.
    await v.owner.call(api.addToWaitlist, { body: { partySize: 2, name: 'Layla', phone: '0501112222' } })
    const report = await v.owner.call(api.report, { query: { from: TODAY, to: TODAY } })
    expect(report.total).toEqual({ bookings: 3, covers: 5, noShows: 1, cancelled: 0 })
    expect(report.noShowRateBp).toBe(5000)
    expect(report.bySource.map((s) => s.source)).toEqual(['phone', 'staff', 'walk_in'])
  })
})

describe('table time', () => {
  it('averages how long parties sat', async () => {
    const v = await venue(3)
    const a = await v.owner.call(api.walkIn, { body: { partySize: 2 } })
    const b = await v.owner.call(api.walkIn, { body: { partySize: 2 } })
    t.clock.advance({ minutes: 60 })
    await v.owner.call(api.setStatus, { params: { id: a.id }, body: { action: 'finish' } })
    t.clock.advance({ minutes: 30 })
    await v.owner.call(api.setStatus, { params: { id: b.id }, body: { action: 'finish' } })
    const report = await v.owner.call(api.report, { query: { from: TODAY, to: TODAY } })
    expect(report.averageTurnMinutes).toBe(75)
  })

  it('does nothing when "table ready" is pressed twice', async () => {
    const v = await venue(2)
    const party = await v.owner.call(api.addToWaitlist, {
      body: { partySize: 2, name: 'Layla', phone: '0501112222' },
    })
    const ready = () => v.owner.call(api.setStatus, { params: { id: party.id }, body: { action: 'ready' } })
    await ready()
    await expect(ready()).resolves.toMatchObject({ status: 'ready' })
    await expect(events(v, 'reservations.table_ready')).resolves.toHaveLength(1)
  })
})

describe('the booking page', () => {
  const online = (extra: object = {}) => ({
    date: TOMORROW,
    time: '20:00',
    partySize: 2,
    name: 'Noor',
    phone: '0507654321',
    language: 'en' as const,
    requestKey: crypto.randomUUID(),
    ...extra,
  })
  const visitor = () => new Client(t.app)

  it('books once, lets the guest move and cancel, and shows nobody else', async () => {
    const v = await venue(1)
    const params = { branchId: v.branchId }
    const guest = visitor()
    await expect(guest.call(api.venue, { params })).rejects.toMatchObject({ status: 404 })
    await rules(v, { online: false })
    await expect(guest.call(api.onlineBook, { params, body: online() })).rejects.toMatchObject({
      code: 'online_closed',
    })
    await rules(v, { online: true })
    await expect(guest.call(api.venue, { params })).resolves.toMatchObject({ online: true, maxParty: 10 })
    const body = online()
    const first = await guest.call(api.onlineBook, { params, body })
    const again = await guest.call(api.onlineBook, { params, body })
    expect(again.token).toBe(first.token)
    expect(first.booking).not.toHaveProperty('tableIds')
    const times = await guest.call(api.onlineTimes, { params, query: { date: TOMORROW, partySize: 2 } })
    expect(times.map((x) => x.time)).not.toContain('20:00')
    await expect(guest.call(api.onlineBook, { params, body: online() })).rejects.toMatchObject({
      code: 'no_table_free',
    })
    await expect(
      guest.call(api.onlineBook, { params, body: online({ time: '03:00' }) }),
    ).rejects.toMatchObject({ code: 'no_table_free' })
    await expect(
      guest.call(api.onlineBook, { params, body: online({ partySize: 30 }) }),
    ).rejects.toMatchObject({ code: 'party_by_phone' })

    const token = { token: first.token }
    // Its own time does not stand in the way of moving by half an hour.
    await expect(
      guest.call(api.myChange, { params: token, body: { date: TOMORROW, time: '20:30', partySize: 2 } }),
    ).resolves.toMatchObject({ at: '2027-01-02T16:30:00.000Z' })
    const forged = { token: `${first.token.slice(0, -2)}xx` }
    await expect(guest.call(api.myCancel, { params: forged })).rejects.toMatchObject({ status: 404 })
    await expect(guest.call(api.myCancel, { params: token })).resolves.toMatchObject({ status: 'cancelled' })
    await expect(guest.call(api.myCancel, { params: token })).resolves.toMatchObject({ status: 'cancelled' })
    await expect(events(v, 'reservations.cancelled')).resolves.toHaveLength(1)
    const id = first.token.split('.')[0] ?? ''
    const link = await t.as(v, (ctx) => manageLink(ctx, id))
    expect(link).toBe(`${t.app.services.config.publicUrl}/book/manage/${first.token}`)
  })

  it('gives the guest their booking as a wallet card, in their language, while it stands', async () => {
    const v = await venue(2)
    await rules(v, { online: true })
    const params = { branchId: v.branchId }
    const guest = visitor()
    const { token } = await guest.call(api.onlineBook, { params, body: online({ language: 'ar' }) })
    const card = await guest.call(api.myWallet, { params: { token } })
    // No seller keys here: a practice card, which says so.
    expect(card.practice).toBe(true)
    expect(card.google).toContain('https://pay.google.com/gp/v/save/')
    const pass = JSON.parse(unzip(card.apple ?? '')['pass.json']?.toString() ?? '{}')
    const text = JSON.stringify(pass)
    expect(text).toContain('حجز طاولة')
    expect(text).toContain('Noor')
    await expect(
      guest.call(api.myWallet, { params: { token: `${token.slice(0, -2)}xx` } }),
    ).rejects.toMatchObject({ status: 404 })
    await guest.call(api.myCancel, { params: { token } })
    await expect(guest.call(api.myWallet, { params: { token } })).rejects.toMatchObject({
      code: 'reservation_over',
    })
  })

  it('stops somebody who hammers it', async () => {
    const v = await venue(20)
    await rules(v, { online: true })
    const params = { branchId: v.branchId }
    const tries = []
    const most = api.onlineBook.limit?.max ?? 0
    for (let i = 0; i <= most; i++) {
      tries.push(
        await visitor()
          .call(api.onlineBook, { params, body: online({ phone: `05000000${10 + i}` }) })
          .then(() => 'booked')
          .catch((e: { code: string }) => e.code),
      )
    }
    expect(tries.indexOf('too_many_requests')).toBe(most)
    // Looking still works, and so does another restaurant for the same address.
    await expect(visitor().call(api.venue, { params })).resolves.toBeTruthy()
    const other = await venue()
    await rules(other, { online: true })
    await expect(
      visitor().call(api.onlineBook, { params: { branchId: other.branchId }, body: online() }),
    ).resolves.toBeTruthy()
  })
})

describe('for the inbox, and between companies', () => {
  it('can book, change and cancel for a phone call', async () => {
    const v = await venue()
    const ctxOf = { companyId: v.companyId, branchId: v.branchId }
    const made = await t.as(ctxOf, (ctx) =>
      book(ctx, {
        ...party(),
        source: 'whatsapp',
        highChairs: 0,
        needs: [],
        allergies: [],
        seating: 'any',
        smoking: false,
        language: 'ar',
        marketingConsent: false,
      }),
    )
    await t.as(ctxOf, (ctx) => change(ctx, made.id, { partySize: 4 }))
    await t.as(ctxOf, (ctx) => cancel(ctx, made.id, 'Called'))
    const slots = await t.as(ctxOf, (ctx) => availability(ctx, { date: TOMORROW, partySize: 4 }))
    expect(slots.every((s) => s.free)).toBe(true)
  })

  it('never reaches another company or branch, and needs the permission', async () => {
    const v = await venue()
    const rival = await venue()
    const theirs = await rival.owner.call(api.book, { body: party() })
    const waiter = await t.person(v, 'waiter')
    await expect(waiter.call(api.day, { query: {} })).resolves.toBeTruthy()
    await expect(waiter.call(api.book, { body: party() })).rejects.toMatchObject({ status: 403 })
    await expect(
      v.owner.call(api.setStatus, { params: { id: theirs.id }, body: { action: 'cancel' } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      v.owner.call(api.book, { body: party({ tableIds: rival.tables.slice(0, 1) }) }),
    ).rejects.toMatchObject({ code: 'unknown_table' })
    const mine = await v.owner.call(api.day, { query: { date: TOMORROW } })
    expect(mine.reservations).toEqual([])
  })
})

describe('who is coming today', () => {
  it('lists today’s parties in order with their table, allergies and a complaint they made', async () => {
    const v = await venue(3)
    const book = (extra: object) => v.owner.call(api.book, { body: party({ date: TODAY, ...extra }) })
    await book({ time: '21:00', name: 'Later', phone: '050 111 1111' })
    await book({ time: '20:00', name: 'Huda', occasion: 'birthday', allergies: ['tree_nuts'] })
    await book({ date: TOMORROW, name: 'Not today', phone: '050 222 2222' })
    await t.drainEvents()
    await t.as(v, async (ctx) => {
      const { guestId } = await ctx.tx
        .selectFrom('reservations.reservation')
        .select('guestId')
        .where('name', '=', 'Huda')
        .executeTakeFirstOrThrow()
      await ctx.tx
        .insertInto('guests.feedback')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: v.branchId,
          guestId,
          rating: 2,
          comment: 'Waited long',
          source: 'staff',
          at: ctx.now.toISOString(),
        })
        .execute()
    })
    const got = await v.owner.call(api.briefing)
    expect(got.day).toBe(TODAY)
    expect(got.parties.map((p) => p.name)).toEqual(['Huda', 'Later'])
    expect(got.parties[0]).toMatchObject({
      time: '20:00',
      occasion: 'birthday',
      allergies: ['tree_nuts'],
      complaint: { rating: 2, comment: 'Waited long' },
    })
    expect(got.parties[0]?.tables).toHaveLength(1)
    expect(got.parties[1]?.complaint).toBeNull()
    const cook = await t.person(v, 'kitchen')
    await expect(cook.call(api.briefing)).rejects.toMatchObject({ status: 403 })
  })
})
