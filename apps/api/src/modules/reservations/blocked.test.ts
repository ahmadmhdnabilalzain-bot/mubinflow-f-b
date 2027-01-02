import { reservationsApi as api, floorApi, guestsApi, identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

// A guest on the do-not-serve list is shown wherever somebody is about to serve them.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function venue() {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 3, seats: 4 }] } })
  const guest = await company.owner.call(guestsApi.create, { body: { name: 'Omar', phones: ['0501234567'] } })
  await company.owner.call(guestsApi.setStatus, {
    params: { id: guest.id },
    body: { vip: false, blockedReason: 'Left without paying' },
  })
  const host = await t.person(company, 'host')
  const waiter = await t.person(company, 'waiter')
  return { company, guest, host, waiter }
}

const party = { date: '2027-01-01', time: '20:00', partySize: 2, name: 'Omar', phone: '050 123 4567' }

describe('a blocked guest', () => {
  it('is flagged on their booking, at the host stand, and the staff are told', async () => {
    const v = await venue()
    const booked = await v.host.call(api.book, { body: party })
    expect(booked.blocked).toBe(true)
    const day = await v.host.call(api.day, { query: { date: party.date } })
    expect(day.reservations[0]).toMatchObject({ blocked: true })
    await t.drainEvents()
    const { items } = await v.company.owner.call(identityApi.listNotifications, { query: {} })
    expect(items.map((n) => n.kind)).toContain('reservations.blocked_guest')
    // Why they are blocked is not for the host stand.
    expect(JSON.stringify(day)).not.toContain('without paying')
  })

  it('is flagged on an order for whoever takes it', async () => {
    const v = await venue()
    const order = await v.waiter.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await v.waiter.call(orderingApi.attachGuest, { params: { id: order.id }, body: { guestId: v.guest.id } })
    const seen = await v.waiter.call(orderingApi.order, { params: { id: order.id } })
    expect(seen.guest).toMatchObject({ blocked: true })
    expect(JSON.stringify(seen)).not.toContain('without paying')
  })

  it('does not flag anybody else', async () => {
    const v = await venue()
    const booked = await v.host.call(api.book, { body: { ...party, name: 'Layla', phone: '050 999 8888' } })
    expect(booked.blocked).toBe(false)
  })
})
