import { reservationsApi as api, floorApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'

// Seating the wrong booking or the wrong table, and taking it back. Friday 1 January 2027, 19:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function venue() {
  t.clock.set('2027-01-01T15:00:00Z')
  const company = await t.company()
  const { owner } = company
  await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
  const menu = await seedMenu(t, company)
  const book = (date: string) =>
    owner.call(api.book, { body: { date, time: '20:00', partySize: 2, name: 'Omar', phone: '0501234567' } })
  const act = (id: string, action: 'seat' | 'arrive' | 'unseat', anyway?: boolean) =>
    owner.call(api.setStatus, { params: { id }, body: { action, ...(anyway ? { anyway } : {}) } })
  const orders = async () => {
    await t.drainEvents()
    return (await owner.call(orderingApi.board)).orders
  }
  const find = async (date: string) => (await owner.call(api.day, { query: { date } })).reservations[0]
  return { company, owner, menu, book, act, orders, find }
}

describe('a booking of another day', () => {
  it('is not seated by one press: staff say they mean it', async () => {
    const v = await venue()
    const tomorrow = await v.book('2027-01-02')
    for (const action of ['seat', 'arrive'] as const) {
      await expect(v.act(tomorrow.id, action)).rejects.toMatchObject({ code: 'not_today' })
    }
    expect((await v.find('2027-01-02'))?.status).toBe('booked')
    expect((await v.act(tomorrow.id, 'seat', true)).status).toBe('seated')
    const today = await v.book('2027-01-01')
    expect((await v.act(today.id, 'arrive')).status).toBe('arrived')
  })
})

describe('not seated after all', () => {
  it('frees the table and the booking is as it was, while nothing was ordered', async () => {
    const v = await venue()
    const booked = await v.book('2027-01-01')
    await v.act(booked.id, 'seat')
    expect(await v.orders()).toHaveLength(1)
    expect(await v.act(booked.id, 'unseat')).toMatchObject({
      status: 'booked',
      seatedAt: null,
      arrivedAt: null,
    })
    expect(await v.orders()).toEqual([])
    // Seated again later, there is an order again.
    await v.act(booked.id, 'seat')
    const again = await v.orders()
    expect(again).toHaveLength(1)
    await v.owner.call(orderingApi.addLines, {
      params: { id: again[0]?.id as string },
      body: { lines: [{ menuItemId: v.menu.items.margherita, qty: 1_000 }], send: true },
    })
    await expect(v.act(booked.id, 'unseat')).rejects.toMatchObject({ code: 'has_order' })
  })

  it('drops a walk-in that never sat down, also before its order was opened', async () => {
    const v = await venue()
    const walked = await v.owner.call(api.walkIn, { body: { partySize: 2 } })
    expect((await v.act(walked.id, 'unseat')).status).toBe('cancelled')
    expect(await v.orders()).toEqual([])
  })

  it('leaves one order when the party is seated again at once', async () => {
    const v = await venue()
    const booked = await v.book('2027-01-01')
    await v.act(booked.id, 'seat')
    await v.act(booked.id, 'unseat')
    await v.act(booked.id, 'seat')
    expect(await v.orders()).toHaveLength(1)
    expect((await v.find('2027-01-01'))?.status).toBe('seated')
  })

  it('puts the booking back when the empty order is closed from its own screen', async () => {
    const v = await venue()
    const booked = await v.book('2027-01-01')
    await v.act(booked.id, 'seat')
    const [order] = await v.orders()
    await v.owner.call(orderingApi.cancelOrder, {
      params: { id: order?.id as string },
      body: { reason: 'Not seated after all' },
    })
    await t.drainEvents()
    expect((await v.find('2027-01-01'))?.status).toBe('booked')
  })
})
