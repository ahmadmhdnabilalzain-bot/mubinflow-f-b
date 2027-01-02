import { floorApi, guestsApi, inboxApi, privacyApi, reservationsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { forgetOldBookings } from '../reservations/application/retention.ts'
import { forgetStaleGuests } from './application/records.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const add = (c: TestCompany, name: string, phone: string) =>
  c.owner.call(guestsApi.create, { body: { name, phones: [phone] } })

/** A company that may telemarket, and a guest who agreed to calls and messages. */
async function venue() {
  t.clock.set('2027-01-04T06:00:00Z')
  const c = await t.company()
  await c.owner.call(guestsApi.saveMarketingSettings, {
    body: { from: '09:00', to: '18:00', maxPerWeek: 2, approvalConfirmed: true },
  })
  const guest = await add(c, 'Agrees', '0501110001')
  await c.owner.call(guestsApi.setMarketing, {
    params: { id: guest.id },
    body: { channels: ['call', 'whatsapp'] },
  })
  return { c, guest }
}

describe('marketing calls', () => {
  it('keeps to the hours, once a day, twice a week without an answer, and the do-not-call list', async () => {
    const { c, guest } = await venue()
    const call = () => c.owner.call(privacyApi.startCall, { params: { id: guest.id } })
    const at = (when: string) => t.clock.set(`${when}+04:00`)

    at('2027-01-04T08:59:00')
    await expect(call()).rejects.toMatchObject({ code: 'call_hours' })
    at('2027-01-04T18:00:00')
    await expect(call()).rejects.toMatchObject({ code: 'call_hours' })

    at('2027-01-04T10:00:00')
    expect(await call()).toMatchObject({ phone: '+971501110001' })
    at('2027-01-04T15:00:00')
    await expect(call()).rejects.toMatchObject({ code: 'call_today' })
    at('2027-01-05T10:00:00')
    await call()
    at('2027-01-06T10:00:00')
    await expect(call()).rejects.toMatchObject({ code: 'call_week' })

    // A week later the way is open again, and an answered call does not count against it.
    at('2027-01-12T10:00:00')
    const third = await call()
    await c.owner.call(privacyApi.callOutcome, { params: { id: third.id }, body: { answered: true } })
    at('2027-01-13T10:00:00')
    await call()
    at('2027-01-14T10:00:00')
    await call()

    await c.owner.call(inboxApi.addDoNotCall, { body: { numbers: ['0501110001'], source: 'staff' } })
    at('2027-01-25T10:00:00')
    await expect(call()).rejects.toMatchObject({ code: 'call_do_not_call' })
    const silent = await add(c, 'Silent', '0501110009')
    await expect(c.owner.call(privacyApi.startCall, { params: { id: silent.id } })).rejects.toMatchObject({
      code: 'call_no_consent',
    })
  })

  it('leaves a number on the do-not-call list out of the downloaded audience', async () => {
    const { c, guest } = await venue()
    const other = await add(c, 'Also', '0501110002')
    await c.owner.call(guestsApi.setMarketing, { params: { id: other.id }, body: { channels: ['whatsapp'] } })
    const { id } = await c.owner.call(guestsApi.createCampaign, {
      body: {
        name: 'New menu',
        audience: { ready: 'all' },
        channel: 'whatsapp',
        messageEn: 'Try our new menu',
        messageAr: 'جرّبوا قائمتنا الجديدة',
        sendAt: '2027-01-04T09:00:00Z',
      },
    })
    await c.owner.call(inboxApi.addDoNotCall, { body: { numbers: ['0501110001'], source: 'staff' } })
    const list = await c.owner.call(guestsApi.campaignAudience, { params: { id } })
    expect(list.map((r) => r.address)).toEqual(['+971501110002'])
    expect(guest.id).not.toBe(other.id)
  })
})

describe('keeping personal data no longer than the owner says', () => {
  it('removes nothing until a period is set, then forgets only the silent ones', async () => {
    const { c, guest } = await venue()
    await c.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
    const booked = await c.owner.call(reservationsApi.book, {
      body: {
        date: '2027-01-05',
        time: '20:00',
        partySize: 2,
        name: 'Noor',
        phone: '0505554433',
        allergies: ['peanuts'],
      },
    })
    const quiet = await add(c, 'Quiet', '0501110003')
    const recent = await add(c, 'Recent', '0501110004')
    const manager = await t.person(c, 'manager')
    await expect(manager.call(privacyApi.saveSettings, { body: { guestMonths: 12 } })).rejects.toMatchObject({
      status: 403,
    })
    // Two years on. Nobody is signed in any more, so the work is run as the night's jobs run it.
    t.clock.set('2029-01-04T06:00:00Z')
    const run = () => t.as(c, forgetStaleGuests)
    const bookings = () => t.as(c, forgetOldBookings)
    const kept = async () =>
      (
        await t.as(c, (ctx) =>
          ctx.tx.selectFrom('guests.guest').select('id').where('erasedAt', 'is', null).execute(),
        )
      )
        .map((g) => g.id)
        .sort()
    const booking = () =>
      t.as(c, (ctx) =>
        ctx.tx
          .selectFrom('reservations.reservation')
          .select(['name', 'phone', 'allergies', 'partySize'])
          .where('id', '=', booked.id)
          .executeTakeFirstOrThrow(),
      )

    expect(await run()).toBe(0)
    await bookings()
    expect((await booking()).name).toBe('Noor')

    await t.as(c, (ctx) => ctx.saveSetting('privacy.settings', { guestMonths: 12, bookingMonths: 12 }, null))
    // The test database keeps its own time for created_at, so the guests' age is set by hand.
    await t.as(c, (ctx) =>
      ctx.tx
        .updateTable('guests.guest')
        .set({ createdAt: '2027-01-04T06:00:00Z' })
        .where('id', 'in', [guest.id, quiet.id])
        .execute(),
    )
    await t.as(c, (ctx) =>
      ctx.tx
        .updateTable('guests.guest')
        .set({ createdAt: t.clock.now().toISOString() })
        .where('id', '=', recent.id)
        .execute(),
    )
    // The two quiet ones, and the profile the booking made.
    expect(await run()).toBe(3)
    expect(await kept()).toEqual([recent.id])
    await bookings()
    expect(await booking()).toEqual({ name: '—', phone: null, allergies: [], partySize: 2 })
  })

  it('keeps a processing record and a breach log that only grows', async () => {
    const { c } = await venue()
    const [entry, breach] = [newId(), newId()]
    await c.owner.call(privacyApi.saveActivity, {
      params: { id: entry },
      body: { name: 'Bookings', purpose: 'Holding a table', dataKept: 'Name, phone', keptFor: '12 months' },
    })
    const body = { foundOn: '2027-01-03', what: 'Lost tablet', dataAffected: 'Booking names' }
    await c.owner.call(privacyApi.saveBreach, { params: { id: breach }, body })
    await expect(
      c.owner.call(privacyApi.saveBreach, {
        params: { id: newId() },
        body: { ...body, foundOn: '2027-02-01' },
      }),
    ).rejects.toMatchObject({ code: 'date_ahead' })
    await c.owner.call(privacyApi.saveBreach, {
      params: { id: breach },
      body: { ...body, authorityToldOn: '2027-01-04' },
    })
    const records = await c.owner.call(privacyApi.records)
    expect(records.activities).toMatchObject([{ name: 'Bookings' }])
    expect(records.breaches).toMatchObject([{ id: breach, authorityToldOn: '2027-01-04' }])
    await c.owner.call(privacyApi.removeActivity, { params: { id: entry } })
    expect((await c.owner.call(privacyApi.records)).activities).toEqual([])
    const rival = await t.company()
    expect((await rival.owner.call(privacyApi.records)).breaches).toEqual([])
  })
})
