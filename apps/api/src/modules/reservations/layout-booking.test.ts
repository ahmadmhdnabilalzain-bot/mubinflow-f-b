import {
  reservationsApi as api,
  BookingRules,
  floorApi,
  guestsApi,
  identityApi,
  nightlifeApi,
  orderingApi,
  paymentsApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { eventBody } from '../../../test/night-fixture.ts'
import { giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

// Booking on the plan of the venue. The clock starts on Friday 1 January 2027, 12:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const DAY = '2027-01-03'
const at = (time: string) => ({ date: DAY, time, partySize: 2 })

interface Setup {
  rules?: Record<string, unknown>
  branch?: Record<string, unknown>
}

async function venue(setup: Setup = {}) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company(setup.branch)
  await company.owner.call(floorApi.quickSetup, {
    body: {
      areas: [
        { name: 'Hall', count: 6, seats: 4 },
        { name: 'Terrace', count: 3, seats: 2, outdoor: true, smoking: true },
      ],
    },
  })
  const save = (rules: Record<string, unknown>) =>
    company.owner.call(api.saveRules, { body: BookingRules.parse({ online: true, ...rules }) })
  await save(setup.rules ?? {})
  const { areas, tables } = await company.owner.call(floorApi.getPlan)
  const table = (name: string) => {
    const found = tables.find((x) => x.name === name)
    if (!found) throw new Error(`no table ${name}`)
    return found
  }
  const branchId = company.branchId
  const guest = t.anonymous()
  const plan = (time: string, more: Record<string, unknown> = {}) =>
    guest.call(api.onlinePlan, { params: { branchId }, query: { ...at(time), ...more } })
  const status = async (time: string, name: string, more: Record<string, unknown> = {}) =>
    (await plan(time, more)).tables.find((x) => x.name === name)?.status
  const hold = (time: string, name: string, more: Record<string, unknown> = {}) =>
    guest.call(api.onlineHold, {
      params: { branchId },
      body: { ...at(time), tableId: table(name).id, ...more },
    })
  let phone = 0
  const book = (time: string, more: Record<string, unknown> = {}) => {
    phone += 1
    return guest.call(api.onlineBook, {
      params: { branchId },
      body: {
        ...at(time),
        name: 'Omar',
        phone: `050 123 45${String(phone).padStart(2, '0')}`,
        language: 'en',
        requestKey: crypto.randomUUID(),
        ...more,
      },
    })
  }
  const day = async () => (await company.owner.call(api.day, { query: { date: DAY } })).reservations
  return {
    company,
    owner: company.owner,
    branchId,
    guest,
    save,
    areas,
    tables,
    table,
    plan,
    status,
    hold,
    book,
    day,
  }
}

const codeOf = async (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (e: { code: string }) => e.code,
  )

describe('the plan a guest sees', () => {
  it('says free, taken, too small or by phone, and nothing about who else comes', async () => {
    const v = await venue()
    await v.owner.call(floorApi.saveTable, {
      params: { id: v.table('2').id },
      body: { ...v.table('2'), combinesWith: [], features: ['phone_only'] },
    })
    await v.owner.call(api.book, {
      body: { ...at('20:00'), name: 'Secret Guest', phone: '0509999999', tableIds: [v.table('1').id] },
    })
    const seen = await v.plan('20:00', { partySize: 4 })
    const of = (name: string) => seen.tables.find((x) => x.name === name)
    expect(of('1')?.status).toBe('taken')
    expect(of('2')?.status).toBe('call')
    expect(of('3')?.status).toBe('free')
    expect(of('7')).toMatchObject({ status: 'too_small' })
    expect(JSON.stringify(seen)).not.toMatch(/Secret|0509999999/)
    expect(seen.areas.map((a) => a.room.backdrop)).toEqual([null, null])
    // Later the same evening the table is free again.
    expect(await v.status('22:00', '1')).toBe('free')
  })

  it('pushes tables together for a party that picks one of them', async () => {
    const v = await venue()
    await v.owner.call(floorApi.saveTable, {
      params: { id: v.table('7').id },
      body: { ...v.table('7'), combinesWith: [v.table('8').id] },
    })
    const seen = await v.plan('20:00', { partySize: 4 })
    expect(seen.tables.find((x) => x.name === '7')).toMatchObject({ status: 'free', joins: ['8'] })
    const made = await v.book('20:00', { tableId: v.table('7').id, partySize: 4 })
    expect(made.booking.tableNames.sort()).toEqual(['7', '8'])
    expect((await v.day())[0]).toMatchObject({ chosenByGuest: true })
    expect(await v.status('20:00', '8')).toBe('taken')
  })

  it('offers the days on which the party still fits', async () => {
    const v = await venue({ rules: { maxDaysAhead: 5, closedDates: ['2027-01-04'] } })
    const days = await v.guest.call(api.onlineDays, {
      params: { branchId: v.branchId },
      query: { partySize: 2 },
    })
    expect(days.map((d) => `${d.date.slice(8)}:${d.free}`)).toEqual([
      '01:true',
      '02:true',
      '03:true',
      '04:false',
      '05:true',
      '06:true',
    ])
  })
})

describe('holding a table while deciding', () => {
  it('keeps it from everybody else, is handed in with the booking, and ends by itself', async () => {
    const v = await venue({ rules: { holdMinutes: 5 } })
    const mine = await v.hold('20:00', '3')
    expect(Date.parse(mine.expiresAt) - t.clock.now().getTime()).toBe(5 * 60_000)
    // My own hold does not stand in my way, everybody else sees it taken.
    expect(await v.status('20:00', '3', { holdKey: mine.holdKey })).toBe('free')
    expect(await v.status('20:00', '3')).toBe('taken')
    expect(await codeOf(v.book('20:00', { tableId: v.table('3').id }))).toBe('table_taken')
    expect(
      await codeOf(
        v.owner.call(api.book, { body: { ...at('20:00'), name: 'Walk', tableIds: [v.table('3').id] } }),
      ),
    ).toBe('table_taken')

    // Picking another table lets the first one go.
    const other = await v.hold('20:00', '4', { holdKey: mine.holdKey })
    expect(await v.status('20:00', '3')).toBe('free')
    const made = await v.book('20:00', { tableId: v.table('4').id, holdKey: other.holdKey })
    expect(made.booking.tableNames).toEqual(['4'])

    const third = await v.hold('20:00', '5')
    t.clock.advance({ minutes: 5, seconds: 1 })
    expect(await v.status('20:00', '5')).toBe('free')
    expect(await codeOf(v.book('20:00', { tableId: v.table('5').id }))).toBe('ok')
    // The hold of the page that slept is worth nothing now.
    expect(await codeOf(v.book('20:00', { tableId: v.table('5').id, holdKey: third.holdKey }))).toBe(
      'table_taken',
    )
  })

  it('lets only one of many who tap the same table at once have it', async () => {
    const v = await venue()
    const holds = await Promise.all(Array.from({ length: 6 }, () => codeOf(v.hold('20:00', '1'))))
    expect(holds.filter((c) => c === 'ok')).toHaveLength(1)
    const bookings = await Promise.all(
      Array.from({ length: 6 }, () => codeOf(v.book('20:00', { tableId: v.table('2').id }))),
    )
    expect(bookings.filter((c) => c === 'ok')).toHaveLength(1)
    const everywhere = (await v.day()).flatMap((r) => r.tableIds)
    expect(new Set(everywhere).size).toBe(everywhere.length)
  })

  it('cannot be used to close the whole room', async () => {
    const v = await venue()
    const codes: string[] = []
    for (const name of ['1', '2', '3', '4', '5']) codes.push(await codeOf(v.hold('20:00', name)))
    expect(codes).toEqual(['ok', 'ok', 'ok', 'too_many_holds', 'too_many_holds'])
    expect(await codeOf(v.book('20:00', { tableId: v.table('5').id }))).toBe('ok')
  })

  it('does not let holds for another day stop anybody holding a table tonight', async () => {
    const v = await venue()
    for (const name of ['1', '2', '3']) await v.hold('20:00', name, { date: '2027-01-05' })
    expect(await codeOf(v.hold('20:00', '4'))).toBe('ok')
  })
})

describe('a minimum spend, a deposit or everything ahead', () => {
  const spend = (values: Record<string, unknown>) => ({ spend: [{ id: crypto.randomUUID(), ...values }] })

  it('shows the price before the table is taken and asks nothing where no rule fits', async () => {
    const v = await venue()
    await v.save(
      spend({ areaIds: [v.areas[1]?.id], minSpendFils: 30_000, depositFils: 5_000, perPerson: true }),
    )
    const seen = await v.plan('20:00')
    expect(seen.tables.find((x) => x.name === '7')?.price).toEqual({
      minSpendFils: 60_000,
      payFils: 10_000,
      prepay: false,
      feeFils: 0,
      lateCancelHours: 24,
    })
    expect(seen.tables.find((x) => x.name === '1')?.price).toBeNull()
    const free = await v.book('20:00', { tableId: v.table('1').id })
    expect(free.booking).toMatchObject({ depositFils: 0, minSpendFils: 0, payBy: null })
  })

  async function prepaid() {
    const v = await venue({ rules: { holdMinutes: 10 } })
    await useTestGateway(v.company)
    await giveTrn(v.company)
    await v.save({
      holdMinutes: 10,
      ...spend({ minSpendFils: 40_000, prepay: true, feeFils: 10_000, lateCancelHours: 24 }),
    })
    const pay = async (token: string) => {
      const { payUrl } = await v.guest.call(api.myDeposit, { params: { token } })
      await payOnline(t, payUrl)
      await t.drainEvents()
    }
    const mine = (token: string) => v.guest.call(api.myBooking, { params: { token } })
    return { ...v, pay, mine }
  }

  it('lets the table go when it is not paid in time, and keeps it when it is', async () => {
    const v = await prepaid()
    const unpaid = await v.book('20:00', { tableId: v.table('1').id })
    const paid = await v.book('20:00', { tableId: v.table('2').id })
    expect(unpaid.booking).toMatchObject({ depositFils: 40_000, minSpendFils: 40_000, canPay: true })
    expect(Date.parse(unpaid.booking.payBy as string) - t.clock.now().getTime()).toBe(10 * 60_000)
    await v.pay(paid.token)
    expect(await v.mine(paid.token)).toMatchObject({ payBy: null, depositPaidFils: 40_000 })

    t.clock.advance({ minutes: 11 })
    // Free for others at once, before anything has run.
    expect(await v.status('20:00', '1')).toBe('free')
    expect(await v.status('20:00', '2')).toBe('taken')
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect(await v.mine(unpaid.token)).toMatchObject({ status: 'cancelled', payBy: null })
    expect(await v.mine(paid.token)).toMatchObject({ status: 'booked' })
  })

  it('asks for the money of a table that a guest moves to, as of one they book', async () => {
    const v = await prepaid()
    const terrace = { areaIds: [v.areas[1]?.id], minSpendFils: 40_000, prepay: true }
    await v.save({ holdMinutes: 10, ...spend(terrace) })
    const made = await v.book('20:00', { tableId: v.table('1').id })
    expect(made.booking).toMatchObject({ depositFils: 0, payBy: null })
    const moved = await v.guest.call(api.myChange, {
      params: { token: made.token },
      body: { ...at('20:00'), tableId: v.table('7').id },
    })
    expect(moved).toMatchObject({ depositFils: 40_000 })
    expect(moved.payBy).not.toBeNull()
    t.clock.advance({ minutes: 11 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect(await v.mine(made.token)).toMatchObject({ status: 'cancelled' })
    expect(await v.status('20:00', '7')).toBe('free')
  })

  it('gives back money that arrives after the table was let go', async () => {
    const v = await prepaid()
    const late = await v.book('20:00', { tableId: v.table('1').id })
    const { payUrl } = await v.guest.call(api.myDeposit, { params: { token: late.token } })
    t.clock.advance({ minutes: 11 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    await payOnline(t, payUrl)
    await t.drainEvents()
    expect(await v.mine(late.token)).toMatchObject({ status: 'cancelled', depositPaidFils: 0 })
  })

  it('holds the bill to the minimum, takes what was paid off it and charges what is missing', async () => {
    const v = await prepaid()
    const menu: SeededMenu = await seedMenu(t, v.company)
    const made = await v.book('20:00', { tableId: v.table('1').id })
    await v.pay(made.token)
    const [booking] = await v.day()
    const id = booking?.id as string
    t.clock.set('2027-01-03T16:00:00Z')
    await v.owner.call(api.setStatus, { params: { id }, body: { action: 'seat' } })
    await t.drainEvents()
    const order = (await v.owner.call(orderingApi.board)).orders[0]
    const orderId = order?.id as string
    const full = await v.owner.call(orderingApi.addLines, {
      params: { id: orderId },
      body: { lines: [{ menuItemId: menu.items.steak, qty: 1_000 }], send: true },
    })
    await t.drainEvents()
    const meter = await v.owner.call(api.orderSpend, { params: { id: orderId } })
    expect(meter.spend).toMatchObject({ bookingId: id, minSpendFils: 40_000 })
    expect(meter.spend?.remainingFils).toBe(40_000 - (full.totals.totalFils ?? 0))
    const view = await v.owner.call(paymentsApi.check, { params: { id: full.checks[0]?.id as string } })
    expect(view.deposits).toMatchObject([{ leftFils: 40_000, matches: true }])

    // A dish given away does not count towards the minimum.
    await v.owner.call(api.shortfall, { params: { id: orderId }, body: { action: 'charge' } })
    const after = await v.owner.call(orderingApi.order, { params: { id: orderId } })
    expect(after.totals.totalFils).toBeGreaterThanOrEqual(40_000)
    expect((await v.owner.call(api.orderSpend, { params: { id: orderId } })).spend?.remainingFils).toBe(0)
  })

  it('keeps the agreed fee for a late cancellation and gives the rest back', async () => {
    const v = await prepaid()
    const made = await v.book('20:00', { tableId: v.table('1').id })
    await v.pay(made.token)
    t.clock.set('2027-01-03T12:00:00Z')
    await v.guest.call(api.myCancel, { params: { token: made.token } })
    await t.drainEvents()
    expect(await v.mine(made.token)).toMatchObject({ status: 'cancelled', depositPaidFils: 10_000 })
  })

  it('asks the price of a night for its VIP table and keeps it off the list of other nights', async () => {
    const v = await venue({ branch: { venueTypes: ['nightclub'], alcoholLicensed: true } })
    await v.owner.call(floorApi.saveArea, {
      params: { id: v.areas[0]?.id as string },
      body: { name: 'Hall', smoking: false, outdoor: false, licensed: true },
    })
    const event = await v.owner.call(nightlifeApi.createEvent, { body: eventBody({ date: DAY }) })
    await v.owner.call(nightlifeApi.publishEvent, { params: { id: event.id } })
    await v.owner.call(nightlifeApi.saveTablePrices, {
      params: { id: event.id },
      body: { prices: [{ tableId: v.table('1').id, minSpendFils: 150_000, perPerson: false }] },
    })
    const seen = await v.plan('20:00')
    expect(seen.eventNight).toBe(true)
    expect(seen.tables.find((x) => x.name === '1')).toMatchObject({
      price: { minSpendFils: 150_000 },
      ageAsk: 21,
    })

    expect(await codeOf(v.book('20:00', { tableId: v.table('1').id }))).toBe('age_needed')
    await v.book('20:00', { tableId: v.table('1').id, confirmedAge: 21 })
    const board = await v.owner.call(nightlifeApi.vipBoard, { query: { eventId: event.id } })
    expect(board.tables.find((x) => x.name === '1')?.booking).toMatchObject({ minSpendFils: 150_000 })
    await expect(
      v.owner.call(nightlifeApi.bookTable, {
        body: { eventId: event.id, tableId: v.table('1').id, name: 'Door', covers: 2 },
      }),
    ).rejects.toMatchObject({ code: 'table_booked' })
  })

  it('asks the dearer minimum of a dearer table that a guest moves to', async () => {
    const v = await venue({ branch: { venueTypes: ['nightclub'], alcoholLicensed: true } })
    await v.owner.call(floorApi.saveArea, {
      params: { id: v.areas[0]?.id as string },
      body: { name: 'Hall', smoking: false, outdoor: false, licensed: true },
    })
    const event = await v.owner.call(nightlifeApi.createEvent, { body: eventBody({ date: DAY }) })
    await v.owner.call(nightlifeApi.publishEvent, { params: { id: event.id } })
    await v.owner.call(nightlifeApi.saveTablePrices, {
      params: { id: event.id },
      body: {
        prices: [
          { tableId: v.table('1').id, minSpendFils: 50_000, perPerson: false },
          { tableId: v.table('2').id, minSpendFils: 500_000, perPerson: false },
        ],
      },
    })
    const made = await v.book('20:00', { tableId: v.table('1').id, confirmedAge: 21 })
    const moved = await v.guest.call(api.myChange, {
      params: { token: made.token },
      body: { ...at('20:00'), tableId: v.table('2').id },
    })
    expect(moved).toMatchObject({ minSpendFils: 500_000 })
  })

  it('asks the age where shisha is smoked', async () => {
    const v = await venue({ branch: { venueTypes: ['shisha'], shishaLicensed: true } })
    const seen = await v.plan('20:00')
    expect(seen.tables.find((x) => x.name === '7')?.ageAsk).toBe(18)
    expect(seen.tables.find((x) => x.name === '1')?.ageAsk).toBeNull()
    expect(seen.anyTable.ageAsk).toBeNull()
  })
})

describe('moving to another table', () => {
  it('is done by the guest on their own page, and told with a message when staff do it', async () => {
    const v = await venue()
    const made = await v.book('20:00', { tableId: v.table('1').id })
    const moved = await v.guest.call(api.myChange, {
      params: { token: made.token },
      body: { ...at('20:00'), tableId: v.table('2').id },
    })
    expect(moved.tableNames).toEqual(['2'])
    expect(await v.status('20:00', '1')).toBe('free')
    const other = await v.book('20:00', { tableId: v.table('1').id })
    expect(
      await codeOf(
        v.guest.call(api.myChange, {
          params: { token: other.token },
          body: { ...at('20:00'), tableId: v.table('2').id },
        }),
      ),
    ).toBe('table_taken')

    const id = (await v.day()).find((r) => r.tableIds.includes(v.table('2').id))?.id as string
    await v.owner.call(api.change, {
      params: { id },
      body: { tableIds: [v.table('3').id], message: 'We gave you the table by the window' },
    })
    expect(await v.guest.call(api.myBooking, { params: { token: made.token } })).toMatchObject({
      tableNames: ['3'],
      venueNote: 'We gave you the table by the window',
    })
  })

  it('is closed to another company and needs the owner’s switch', async () => {
    const v = await venue()
    const rival = await venue()
    expect(
      await codeOf(
        v.guest.call(api.onlineHold, {
          params: { branchId: v.branchId },
          body: { ...at('20:00'), tableId: rival.table('1').id },
        }),
      ),
    ).toBe('table_taken')
    await v.owner.call(identityApi.me)
    await v.save({ online: false })
    expect(await codeOf(v.plan('20:00'))).toBe('online_closed')
  })
})

describe('what a guest paid and said stays in sight', () => {
  async function paidBooking() {
    const v = await venue()
    await useTestGateway(v.company)
    await v.save({
      spend: [{ id: crypto.randomUUID(), tableIds: [v.table('1').id], depositFils: 20_000, feeFils: 5_000 }],
    })
    const made = await v.book('20:00', { tableId: v.table('1').id })
    const { payUrl } = await v.guest.call(api.myDeposit, { params: { token: made.token } })
    await payOnline(t, payUrl)
    await t.drainEvents()
    const mine = () => v.guest.call(api.myBooking, { params: { token: made.token } })
    return { ...v, token: made.token, mine }
  }

  it('shows the money to guest and staff after a move to a table that asks for none', async () => {
    const v = await paidBooking()
    await v.guest.call(api.myChange, {
      params: { token: v.token },
      body: { ...at('20:00'), tableId: v.table('2').id },
    })
    expect(await v.mine()).toMatchObject({ depositFils: 0, depositPaidFils: 20_000 })
    expect((await v.day())[0]).toMatchObject({ depositFils: 0, depositPaidFils: 20_000 })
  })

  it('says before a cancellation what is kept and what comes back', async () => {
    const v = await paidBooking()
    expect(await v.mine()).toMatchObject({ cancelKeptFils: 0, cancelBackFils: 20_000 })
    t.clock.set('2027-01-03T12:00:00Z')
    expect(await v.mine()).toMatchObject({ cancelKeptFils: 5_000, cancelBackFils: 15_000 })
    await v.guest.call(api.myCancel, { params: { token: v.token } })
    await t.drainEvents()
    expect(await v.mine()).toMatchObject({ depositPaidFils: 5_000 })
  })

  it('lets the guest see and correct the allergy, and tells the staff at once', async () => {
    const v = await venue()
    const made = await v.book('20:00', { allergies: ['milk'], allergyConsent: true })
    expect(made.booking.allergies).toEqual(['milk'])
    // Also close to the time, when the booking itself can no longer be changed.
    t.clock.set('2027-01-03T15:45:00Z')
    const saved = await v.guest.call(api.myAllergies, {
      params: { token: made.token },
      body: { allergies: ['peanuts', 'milk'], allergyConsent: true },
    })
    expect(saved.allergies.sort()).toEqual(['milk', 'peanuts'])
    expect((await v.day())[0]?.allergies.sort()).toEqual(['milk', 'peanuts'])
    const { items } = await v.owner.call(identityApi.listNotifications, { query: {} })
    expect(items.filter((n) => n.kind === 'reservations.allergy_changed')).toHaveLength(1)
  })
})

describe('a number nobody has shown to be theirs', () => {
  const tried = async (work: Promise<unknown>) => codeOf(work)
  const profiles = async (v: Awaited<ReturnType<typeof venue>>) => (await v.day()).map((r) => r.guestId)

  it('never joins the profile somebody else holds, and makes one of a new number once the party is here', async () => {
    const v = await venue()
    const known = await v.owner.call(guestsApi.create, {
      body: { name: 'Layla', phones: ['0501234501'] },
    })
    // The first booking types her number, the second one nobody has.
    await v.book('18:00')
    await v.book('20:00')
    expect(await profiles(v)).toEqual([null, null])
    for (const [i, made] of (await v.day()).entries()) {
      const tableIds = [v.table(String(i + 1)).id]
      await v.owner.call(api.setStatus, {
        params: { id: made.id },
        body: { action: 'seat', tableIds, anyway: true },
      })
    }
    const [typed, fresh] = await profiles(v)
    // Her passes, credit and points are not offered to whoever sits there.
    expect(typed).toBeNull()
    expect(fresh).not.toBeNull()
    expect(fresh).not.toBe(known.id)
  })

  it('is asked for a code after a few bookings from one address', async () => {
    const v = await venue()
    const codes: string[] = []
    for (const time of ['18:00', '18:30', '19:00', '19:30']) codes.push(await tried(v.book(time)))
    expect(codes).toEqual(['ok', 'ok', 'ok', 'phone_code_needed'])
    const sent = await v.guest.call(api.onlinePhoneCode, {
      params: { branchId: v.branchId },
      body: { phone: '050 123 4509', language: 'en' },
    })
    const withCode = (phoneCode: string) => v.book('19:30', { phone: '0501234509', phoneCode })
    expect(await tried(withCode(sent.testCode === '000000' ? '111111' : '000000'))).toBe('phone_code_wrong')
    expect(await tried(withCode(sent.testCode as string))).toBe('ok')
  })

  it('is asked for a code where the venue wants one, or when a night fills fast', async () => {
    const always = await venue({ rules: { confirmPhone: 'always' } })
    expect(await tried(always.book('20:00'))).toBe('phone_code_needed')
    const busy = await venue({ rules: { busyPerHour: 2 } })
    expect([
      await tried(busy.book('18:00')),
      await tried(busy.book('18:30')),
      await tried(busy.book('19:00')),
    ]).toEqual(['ok', 'ok', 'phone_code_needed'])
    const never = await venue({ rules: { confirmPhone: 'never', busyPerHour: 1 } })
    expect(await tried(never.book('18:00'))).toBe('ok')
    expect(await tried(never.book('18:30'))).toBe('ok')
  })
})
