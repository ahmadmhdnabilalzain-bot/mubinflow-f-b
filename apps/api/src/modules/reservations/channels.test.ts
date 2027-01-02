import { reservationsApi as api, floorApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { signCall } from './domain/channel-signature.ts'

let t: TestApp
let company: TestCompany
let channelId: string
let secret: string

// Tomorrow, so that every time of the day is still ahead.
const DATE = '2027-01-02'

beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T06:00:00Z')
  company = await t.company()
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
  const { rules } = await company.owner.call(api.getRules)
  await company.owner.call(api.saveRules, { body: { ...rules, online: true } })
  channelId = crypto.randomUUID()
  const made = await company.owner.call(api.saveChannel, {
    params: { id: channelId },
    body: { name: 'Table Finder', kind: 'partner', enabled: true },
  })
  secret = made.secret ?? ''
})
afterAll(() => t.close())

async function send(
  operation: string,
  body: unknown,
  options: { secret?: string; signedAs?: string; at?: Date; raw?: string; channel?: string } = {},
) {
  const payload = options.raw ?? JSON.stringify(body)
  const response = await t.app.http.inject({
    method: 'POST',
    url: `/api/reservations/channel/${options.channel ?? channelId}/${operation}`,
    headers: {
      'content-type': 'application/json',
      ...signCall(
        options.secret ?? secret,
        options.signedAs ?? operation,
        payload,
        options.at ?? t.clock.now(),
      ),
    },
    payload,
  })
  return { status: response.statusCode, body: response.json() }
}

const booking = (ref: string, extra: object = {}) => ({
  ref,
  date: DATE,
  time: '19:00',
  partySize: 2,
  name: 'Noor',
  phone: '050 111 2222',
  ...extra,
})
const day = async () => (await company.owner.call(api.day, { query: { date: DATE } })).reservations

describe('a booking site', () => {
  it('asks for free times, books once however often it asks, and the host sees where it came from', async () => {
    const free = await send('availability', { date: DATE, partySize: 2 })
    expect(free.status).toBe(200)
    expect(free.body.times.map((s: { time: string }) => s.time)).toContain('19:00')

    const [first, second] = await Promise.all([send('book', booking('TF-1')), send('book', booking('TF-1'))])
    expect([first.status, second.status]).toEqual([200, 200])
    expect(first.body).toEqual(second.body)
    expect(first.body).toMatchObject({
      ref: 'TF-1',
      status: 'booked',
      date: DATE,
      time: '19:00',
      partySize: 2,
    })
    expect(first.body.manageUrl).toContain('/book/manage/')

    const mine = (await day()).filter((r) => r.source === 'partner')
    expect(mine).toMatchObject([{ name: 'Noor', channelName: 'Table Finder', phone: '+971501112222' }])
    const report = await company.owner.call(api.report, { query: { from: DATE, to: DATE } })
    expect(report.bySource).toMatchObject([{ source: 'partner', channel: 'Table Finder', bookings: 1 }])
  })

  it('changes and cancels its own booking, and asks how it stands', async () => {
    const moved = await send('change', { ref: 'TF-1', date: DATE, time: '20:00', partySize: 3 })
    expect(moved).toMatchObject({ status: 200, body: { time: '20:00', partySize: 3 } })
    expect((await send('status', { ref: 'TF-1' })).body).toMatchObject({ status: 'booked', time: '20:00' })
    const gone = await send('cancel', { ref: 'TF-1' })
    expect(gone).toMatchObject({ status: 200, body: { status: 'cancelled' } })
    expect((await send('cancel', { ref: 'TF-1' })).body).toEqual(gone.body)
    // A cancelled booking sent again is still the cancelled one, not a new table.
    expect((await send('book', booking('TF-1'))).body.status).toBe('cancelled')
  })

  it('can name allergies, and words about one in the notes go to a person', async () => {
    await send(
      'book',
      booking('TF-4', { time: '13:00', allergies: ['peanuts'], name: 'Sami', phone: '0508880001' }),
    )
    await send(
      'book',
      booking('TF-5', {
        time: '15:00',
        notes: 'My son has a nut allergy',
        name: 'Lina',
        phone: '0508880002',
      }),
    )
    const [named, written] = [
      (await day()).find((r) => r.phone === '+971508880001'),
      (await day()).find((r) => r.phone === '+971508880002'),
    ]
    expect(named?.allergies).toEqual(['peanuts'])
    // Nothing is guessed from free words.
    expect(written?.allergies).toEqual([])
    const { items } = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(items.filter((n) => n.kind === 'reservations.allergy_to_check')).toMatchObject([
      { params: { channel: 'Table Finder', note: 'My son has a nut allergy' } },
    ])
    await send('change', {
      ref: 'TF-4',
      date: DATE,
      time: '13:00',
      partySize: 2,
      allergies: ['peanuts', 'milk'],
    })
    expect((await day()).find((r) => r.phone === '+971508880001')?.allergies).toEqual(['peanuts', 'milk'])
    expect((await send('book', booking('TF-6', { allergies: ['something'] }))).status).toBe(400)
  })

  it('is believed only when its signature fits the call', async () => {
    const book = booking('TF-2')
    expect((await send('book', book, { secret: 'someone-else' })).status).toBe(401)
    expect((await send('cancel', { ref: 'TF-1' }, { signedAs: 'status' })).status).toBe(401)
    const old = new Date(t.clock.now().getTime() - 6 * 60_000)
    expect((await send('book', book, { at: old })).status).toBe(401)
    expect((await send('book', null, { raw: 'not json' })).status).toBe(400)
    expect((await send('book', { ref: 'TF-2' })).status).toBe(400)
    expect((await send('delete', book)).status).toBe(404)
    expect((await send('book', book, { channel: crypto.randomUUID() })).status).toBe(404)
    expect((await day()).filter((r) => r.name === 'Noor' && r.status === 'booked')).toHaveLength(0)
  })

  it('gets no table the venue does not offer, and reaches no booking that is not its own', async () => {
    const closed = await send('book', booking('TF-3', { time: '03:15' }))
    expect(closed).toMatchObject({ status: 409, body: { error: { code: 'no_table_free' } } })
    const other = crypto.randomUUID()
    const made = await company.owner.call(api.saveChannel, {
      params: { id: other },
      body: { name: 'Elsewhere', kind: 'partner', enabled: true },
    })
    const asOther = { secret: made.secret ?? '', channel: other }
    expect((await send('cancel', { ref: 'TF-1' }, asOther)).status).toBe(404)
  })

  it('has each signed change counted once: a copy sent later moves nothing', async () => {
    const ref = 'TF-ONCE'
    expect((await send('book', booking(ref, { phone: '050 999 8888' }))).status).toBe(200)
    const at = t.clock.now()
    const toEight = { ref, date: DATE, time: '20:00', partySize: 2 }
    expect((await send('change', toEight, { at })).body.time).toBe('20:00')
    t.clock.advance({ seconds: 30 })
    await send('change', { ref, date: DATE, time: '21:00', partySize: 2 })
    // The first message again, still inside its five minutes: the partner is told how things stand.
    const copy = await send('change', toEight, { at })
    expect(copy).toMatchObject({ status: 200, body: { ref, time: '21:00' } })
    await send('cancel', { ref })
  })

  it('stops at once when switched off or given a new secret', async () => {
    const replaced = await company.owner.call(api.newChannelSecret, { params: { id: channelId } })
    expect((await send('status', { ref: 'TF-1' })).status).toBe(401)
    secret = replaced.secret
    expect((await send('status', { ref: 'TF-1' })).status).toBe(200)
    await company.owner.call(api.saveChannel, {
      params: { id: channelId },
      body: { name: 'Table Finder', kind: 'partner', enabled: false },
    })
    expect((await send('status', { ref: 'TF-1' })).status).toBe(404)
  })

  it('is set up only by somebody who may change booking settings', async () => {
    const host = await t.person(company, 'host')
    await expect(host.call(api.channels)).rejects.toMatchObject({ status: 403 })
    const listed = await company.owner.call(api.channels)
    expect(listed.sites).toEqual([expect.objectContaining({ id: 'reserve_with_google', partnerOnly: true })])
    expect(JSON.stringify(listed)).not.toContain(secret)
  })
})

describe('the practice channel', () => {
  const practice = crypto.randomUUID()

  it('books a table as a partner would, and does not exist on a live system', async () => {
    const made = await company.owner.call(api.saveChannel, {
      params: { id: practice },
      body: { name: 'Practice', kind: 'practice', enabled: true },
    })
    const booked = await company.owner.call(api.practiceBooking, { params: { id: practice } })
    expect(booked).toMatchObject({ source: 'partner', channelName: 'Practice', partySize: 2 })

    const { config } = t.app.services
    const was = config.env
    config.env = 'production'
    try {
      const call = await send(
        'availability',
        { date: DATE, partySize: 2 },
        { secret: made.secret ?? '', channel: practice },
      )
      expect(call.status).toBe(404)
      await expect(
        company.owner.call(api.practiceBooking, { params: { id: practice } }),
      ).rejects.toMatchObject({
        code: 'practice_channel_off',
      })
      await expect(
        company.owner.call(api.saveChannel, {
          params: { id: crypto.randomUUID() },
          body: { name: 'Practice two', kind: 'practice', enabled: true },
        }),
      ).rejects.toMatchObject({ code: 'practice_channel_off' })
      expect((await company.owner.call(api.channels)).practiceAvailable).toBe(false)
    } finally {
      config.env = was
    }
    await company.owner.call(identityApi.me)
  })
})
