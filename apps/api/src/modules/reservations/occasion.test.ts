import { reservationsApi as api, BookingRules, floorApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

// A birthday booked by the guest, and what staff get ready for it. Friday 1 January 2027, 12:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const TASKS = ['Order flowers', 'Tell the DJ']

describe('a booking for an occasion', () => {
  it('offers the occasions with tasks, tells the staff and ticks them off', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const { owner, branchId } = company
    await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
    await owner.call(api.saveRules, {
      body: BookingRules.parse({ online: true, occasionTasks: [{ occasion: 'birthday', tasks: TASKS }] }),
    })
    const guest = t.anonymous()
    expect((await guest.call(api.venue, { params: { branchId } })).occasions).toEqual(['birthday'])
    await guest.call(api.onlineBook, {
      params: { branchId },
      body: {
        date: '2027-01-01',
        time: '20:00',
        partySize: 2,
        name: 'Mariam',
        phone: '0501234567',
        language: 'ar',
        occasion: 'birthday',
        requestKey: crypto.randomUUID(),
      },
    })
    await t.drainEvents()
    const { items } = await owner.call(identityApi.listNotifications, { query: {} })
    expect(items.map((n) => n.kind)).toContain('reservations.occasion')
    const day = await owner.call(api.day, { query: { date: '2027-01-01' } })
    const id = day.reservations[0]?.id as string
    const list = () => owner.call(api.occasionList, { params: { id } })
    expect((await list()).tasks).toEqual(TASKS.map((task) => ({ task, done: false })))
    await owner.call(api.occasionTick, { params: { id }, body: { task: 'Tell the DJ', done: true } })
    await owner.call(api.occasionTick, { params: { id }, body: { task: 'Tell the DJ', done: true } })
    expect((await list()).tasks).toEqual([
      { task: 'Order flowers', done: false },
      { task: 'Tell the DJ', done: true },
    ])
    await expect(
      owner.call(api.occasionTick, { params: { id }, body: { task: 'Fireworks', done: true } }),
    ).rejects.toMatchObject({ code: 'unknown_task' })
  })
})
