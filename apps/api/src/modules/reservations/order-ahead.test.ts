import {
  reservationsApi as api,
  BookingRules,
  floorApi,
  identityApi,
  orderingApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

// Ordering and paying ahead of a booking. The clock starts on Friday 1 January 2027, 12:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const DAY = '2027-01-01'
/** 20:00 in Dubai. */
const START = '2027-01-01T16:00:00.000Z'

async function venue(rules: Record<string, unknown> = {}) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
  const menu: SeededMenu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(api.saveRules, {
    body: BookingRules.parse({
      online: true,
      orderAhead: true,
      spend: [{ id: crypto.randomUUID(), minSpendFils: 50_000 }],
      ...rules,
    }),
  })
  const guest = t.anonymous()
  const made = await guest.call(api.onlineBook, {
    params: { branchId: company.branchId },
    body: {
      date: DAY,
      time: '20:00',
      partySize: 2,
      name: 'Omar',
      phone: '0501234567',
      language: 'en',
      allergies: ['milk'],
      allergyConsent: true,
      requestKey: crypto.randomUUID(),
    },
  })
  const token = made.token
  const view = () => guest.call(api.myOrderAhead, { params: { token } })
  const send = (more: Record<string, unknown> = {}) =>
    guest.call(api.myOrderSend, {
      params: { token },
      body: {
        lines: [{ menuItemId: menu.items.margherita, qty: 1_000, confirmAllergy: true }],
        readyAt: START,
        acceptRule: true,
        language: 'en',
        ...more,
      },
    })
  const pay = async (payUrl: string) => {
    await payOnline(t, payUrl)
    await t.drainEvents()
  }
  const kitchen = () => company.owner.call(orderingApi.kitchen, { query: {} })
  const booking = async () => (await company.owner.call(api.day, { query: { date: DAY } })).reservations[0]
  const notices = async () =>
    (await company.owner.call(identityApi.listNotifications, { query: {} })).items.map((n) => n.kind)
  return { company, owner: company.owner, menu, guest, token, view, send, pay, kitchen, booking, notices }
}

const tickets = async (v: Awaited<ReturnType<typeof venue>>) =>
  v.company.owner
    .call(orderingApi.kitchen, { query: {} })
    .then((k) => k.tickets.map((x) => `${x.state}:${x.customerName}`))

describe('ordering ahead', () => {
  it('offers the menu without what needs an ID, and asks the guest to accept the rule', async () => {
    const v = await venue()
    const seen = await v.view()
    expect(seen.freeHours).toBeNull()
    expect(seen.earliest).toBe(START)
    const ids = seen.menu.items.map((i) => i.id)
    expect(ids).toContain(v.menu.items.margherita)
    expect(ids).not.toContain(v.menu.items.mojito)
    await expect(v.send({ acceptRule: false })).rejects.toMatchObject({ status: 422 })
    await expect(v.send({ lines: [{ menuItemId: v.menu.items.mojito, qty: 1_000 }] })).rejects.toMatchObject({
      code: 'not_sold_here',
    })
    await expect(v.send({ readyAt: '2027-01-01T20:00:00.000Z' })).rejects.toMatchObject({
      code: 'ready_time',
    })
  })

  it('reaches the kitchen only once paid, in time, with the allergy, and counts towards the minimum', async () => {
    const v = await venue()
    const { payUrl } = await v.send()
    await t.drainEvents()
    expect(await tickets(v)).toEqual([])
    await v.pay(payUrl)
    const order = (await v.view()).order
    expect(order).toMatchObject({ state: 'paid', readyAt: START })
    const held = (await v.kitchen()).tickets
    expect(held).toHaveLength(1)
    expect(held[0]).toMatchObject({ state: 'held', customerName: expect.stringMatching(/^Omar · \d/) })
    expect(held[0]?.allergies).toContain('milk')
    expect((await v.booking())?.aheadFils).toBe(order?.totalFils)
    await expect(v.send()).rejects.toMatchObject({ code: 'ahead_paid' })

    // Late: the food waits too. Then its time comes and it is fired by itself.
    await v.guest.call(api.myOrderTime, {
      params: { token: v.token },
      body: { readyAt: '2027-01-01T16:30:00.000Z' },
    })
    t.clock.set('2027-01-01T16:00:00Z')
    await t.app.worker.runDueSchedules()
    expect((await v.kitchen()).tickets[0]?.state).toBe('held')
    t.clock.set('2027-01-01T16:29:00Z')
    await t.app.worker.runDueSchedules()
    expect((await v.kitchen()).tickets[0]?.state).toBe('new')
  })

  it('leaves only the rest of the minimum to spend at the table', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    const total = (await v.view()).order?.totalFils ?? 0
    expect(total).toBeGreaterThan(0)
    t.clock.set(START)
    await v.owner.call(api.setStatus, {
      params: { id: (await v.booking())?.id as string },
      body: { action: 'seat' },
    })
    await t.drainEvents()
    const order = (await v.owner.call(orderingApi.board)).orders[0]
    const meter = await v.owner.call(api.orderSpend, { params: { id: order?.id as string } })
    expect(meter.spend).toMatchObject({ minSpendFils: 50_000 - total, remainingFils: 50_000 - total })
  })

  it('keeps the money by default when the guest cancels, and takes the food from the kitchen', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    await v.guest.call(api.myCancel, { params: { token: v.token } })
    await t.drainEvents()
    expect(await tickets(v)).toEqual([])
    expect(await v.notices()).not.toContain('reservations.ahead_to_return')
  })

  it('tells the staff to give it back when the venue cancels, or within a softer rule', async () => {
    const v = await venue()
    await v.pay((await v.send()).payUrl)
    await v.owner.call(api.setStatus, {
      params: { id: (await v.booking())?.id as string },
      body: { action: 'cancel', waiveFee: true },
    })
    expect(await v.notices()).toContain('reservations.ahead_to_return')

    const soft = await venue({ aheadFreeHours: 2 })
    expect((await soft.view()).freeHours).toBe(2)
    await soft.pay((await soft.send()).payUrl)
    await soft.guest.call(api.myCancel, { params: { token: soft.token } })
    expect(await soft.notices()).toContain('reservations.ahead_to_return')
  })

  it('is closed where the venue has not switched it on', async () => {
    const v = await venue({ orderAhead: false })
    await expect(v.view()).rejects.toMatchObject({ code: 'ahead_off' })
    await expect(v.send()).rejects.toMatchObject({ code: 'ahead_off' })
  })
})
