import { reservationsApi as api, BookingRules, floorApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

// Needs a guest tells once: a step-free way in, high chairs, a quiet corner, the prayer room.
// The clock starts on Friday 1 January 2027, 12:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const DAY = '2027-01-01'

async function venue() {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  const { owner } = company
  await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
  const plan = await owner.call(floorApi.listTables)
  const ramp = plan[1]
  if (!ramp) throw new Error('no table')
  const { id, ...input } = ramp
  await owner.call(floorApi.saveTable, { params: { id }, body: { ...input, features: ['accessible'] } })
  await owner.call(api.saveRules, {
    body: BookingRules.parse({ online: true, prayerRoom: 'First floor, beside the lifts' }),
  })
  const params = { branchId: company.branchId }
  const guest = t.anonymous()
  const book = (extra: Record<string, unknown> = {}, phone = '0501234567') =>
    guest.call(api.onlineBook, {
      params,
      body: {
        date: DAY,
        time: '20:00',
        partySize: 2,
        name: 'Mariam',
        phone,
        language: 'en',
        requestKey: crypto.randomUUID(),
        ...extra,
      },
    })
  const day = () => owner.call(api.day, { query: { date: DAY } })
  const noticed = () =>
    t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select(['kind', 'permission'])
        .where('kind', '=', 'reservations.needs_table')
        .execute(),
    )
  return { company, owner, guest, params, book, day, noticed, ramp: id }
}

describe('what a guest needs', () => {
  it('is on the booking, and the step-free table is kept for them', async () => {
    const v = await venue()
    expect((await v.guest.call(api.venue, { params: v.params })).prayerRoom).toBe(
      'First floor, beside the lifts',
    )
    // Somebody without needs is not given the step-free table while another is free.
    await v.book({}, '0501111111')
    const { booking, token } = await v.book({ needs: ['step_free', 'prayer_room'], highChairs: 2 })
    expect(booking).toMatchObject({ needs: ['step_free', 'prayer_room'], highChairs: 2 })
    expect((await v.guest.call(api.myBooking, { params: { token } })).needs).toEqual([
      'step_free',
      'prayer_room',
    ])
    const mine = (await v.day()).reservations.find((r) => r.needs.length > 0)
    expect(mine).toMatchObject({ tableIds: [v.ramp], highChairs: 2, name: 'Mariam' })
    expect(await v.noticed()).toEqual([])
  })

  it('tells the host when no step-free table is left for them', async () => {
    const v = await venue()
    await v.owner.call(api.book, {
      body: { date: DAY, time: '20:00', partySize: 2, name: 'Taken', tableIds: [v.ramp] },
    })
    const { booking } = await v.book({ needs: ['step_free'] })
    expect(booking.needs).toEqual(['step_free'])
    expect(await v.noticed()).toEqual([
      { kind: 'reservations.needs_table', permission: 'reservations.manage' },
    ])
  })

  it('moves to the step-free table when the need is told later', async () => {
    const v = await venue()
    const made = await v.owner.call(api.book, {
      body: { date: DAY, time: '20:00', partySize: 2, name: 'Later' },
    })
    expect(made.tableIds).not.toEqual([v.ramp])
    const changed = await v.owner.call(api.change, {
      params: { id: made.id },
      body: { needs: ['step_free'] },
    })
    expect(changed).toMatchObject({ needs: ['step_free'], tableIds: [v.ramp] })
  })
})
