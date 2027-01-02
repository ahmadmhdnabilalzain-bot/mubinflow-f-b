import { channelsApi, complianceApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerForVat, seedApp } from '../../../test/channels-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { courierFor } from './application/courier-connections.ts'
import { watchCouriers } from './application/couriers.ts'

/** Couriers of other companies (7.10.4), tried with the practice courier. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let app: { id: string; secret: string }
const courier = newId()

beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T15:00:00Z')
  company = await t.company()
  await registerForVat(company)
  menu = await seedMenu(t, company)
  app = await seedApp(company, { mode: 'by_hand' })
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
})
afterAll(() => t.close())
beforeEach(() =>
  company.owner.call(channelsApi.saveCourier, {
    params: { id: courier },
    body: { name: 'Practice riders', provider: 'practice', auto: false, active: true },
  }),
)

const board = () => company.owner.call(channelsApi.deliveries)
const watch = () => t.as(company, (ctx) => watchCouriers(ctx))
const delivery = async (orderId: string) => (await board()).deliveries.find((d) => d.orderId === orderId)
const minutes = async (n: number) => {
  t.clock.advance({ minutes: n })
  await watch()
}

/** An order with an address, paid unless said otherwise: a courier brings no cash back. */
const order = async (paid = true) => {
  const { order: taken } = await company.owner.call(channelsApi.typeOrder, {
    body: {
      appId: app.id,
      code: newId().slice(-6),
      ownDelivery: true,
      address: 'Villa 12, Al Wasl',
      lines: [{ menuItemId: menu.items.margherita, qty: 1 }],
    },
  })
  const orderId = taken.orderId as string
  if (paid) {
    const view = await company.owner.call(orderingApi.order, { params: { id: orderId } })
    await company.owner.call(paymentsApi.pay, {
      params: { id: view.checks[0]?.id ?? '' },
      body: {
        paymentId: newId(),
        method: 'bank_transfer',
        amountFils: view.checks[0]?.openFils ?? 0,
        detail: 'Paid online',
      },
    })
  }
  return orderId
}
const book = async (orderId: string) => {
  const quote = await company.owner.call(channelsApi.courierQuote, {
    params: { id: orderId },
    body: { courierId: courier },
  })
  await company.owner.call(channelsApi.bookCourier, {
    params: { id: orderId },
    body: { courierId: courier, feeFils: quote.feeFils },
  })
  return quote
}

describe('a courier of another company', () => {
  it('quotes, is booked, is followed to the door and leaves proof', async () => {
    const orderId = await order()
    const quote = await book(orderId)
    expect(quote).toMatchObject({ feeFils: 1_500 })
    expect(await delivery(orderId)).toMatchObject({
      state: 'assigned',
      courier: { state: 'booked', quotedFils: 1_500, courierName: 'Practice riders' },
    })
    await expect(
      company.owner.call(channelsApi.assign, { params: { id: orderId }, body: { driverId: null } }),
    ).rejects.toMatchObject({ code: 'with_courier' })

    await minutes(3)
    const coming = await delivery(orderId)
    expect(coming?.courier).toMatchObject({ state: 'rider_assigned', riderName: 'Practice rider' })
    expect(coming?.courier?.lat).toBeTypeOf('number')

    await minutes(6)
    expect(await delivery(orderId)).toMatchObject({ state: 'out', courier: { state: 'picked_up' } })
    await expect(
      company.owner.call(channelsApi.cancelCourier, { params: { id: orderId } }),
    ).rejects.toMatchObject({ code: 'courier_has_food' })

    await minutes(15)
    const done = await delivery(orderId)
    expect(done).toMatchObject({ state: 'delivered', courier: { state: 'delivered', costFils: 1_500 } })
    expect(done?.courier?.proofReceivedBy).toBeTruthy()
  })

  it('is held to the same 30 minutes on the road as our own driver, in the safety records', async () => {
    const orderId = await order()
    await book(orderId)
    await minutes(9)
    expect((await delivery(orderId))?.state).toBe('out')
    // The rider left with it 40 minutes before it was noticed at the door.
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('channels.delivery')
        .set({ outAt: new Date(ctx.now.getTime() - 40 * 60_000).toISOString() })
        .where('orderId', '=', orderId)
        .execute(),
    )
    await minutes(15)
    await t.drainEvents()
    expect(await delivery(orderId)).toMatchObject({ state: 'delivered', overTime: true })
    const day = new Date(t.clock.now().getTime() + 4 * 3_600_000).toISOString().slice(0, 10)
    const { entries } = await company.owner.call(complianceApi.records, {
      query: { from: day, to: day, kind: 'delivery' },
    })
    expect(entries.filter((e) => e.problem === 'too_long')).toHaveLength(1)
  })

  it('can be cancelled before the rider has the food, and booked again', async () => {
    const orderId = await order()
    await book(orderId)
    await company.owner.call(channelsApi.cancelCourier, { params: { id: orderId } })
    expect(await delivery(orderId)).toMatchObject({ state: 'waiting', courier: null })
    await book(orderId)
    expect((await delivery(orderId))?.courier?.state).toBe('booked')
  })

  it('is not booked for an order that still has to be paid at the door, or at another price', async () => {
    const unpaid = await order(false)
    await expect(book(unpaid)).rejects.toMatchObject({ code: 'courier_no_cash' })
    const paid = await order()
    await expect(
      company.owner.call(channelsApi.bookCourier, {
        params: { id: paid },
        body: { courierId: courier, feeFils: 100 },
      }),
    ).rejects.toMatchObject({ code: 'courier_price_changed' })
  })

  it('is called by the rule when no driver of our own is free', async () => {
    await company.owner.call(channelsApi.saveCourier, {
      params: { id: courier },
      body: { name: 'Practice riders', provider: 'practice', auto: true, active: true },
    })
    const driver = newId()
    await company.owner.call(channelsApi.saveDriver, {
      params: { id: driver },
      body: { name: 'Bilal', expires: { rider_permit: '2027-06-01' } },
    })
    const first = await order()
    await watch()
    expect((await delivery(first))?.courier).toBeNull()
    await company.owner.call(channelsApi.assign, { params: { id: first }, body: { driverId: driver } })
    const second = await order()
    await watch()
    expect((await delivery(second))?.courier?.state).toBe('booked')
  })

  it('is called when our drivers have all ended their work', async () => {
    await company.owner.call(channelsApi.saveCourier, {
      params: { id: courier },
      body: { name: 'Practice riders', provider: 'practice', auto: true, active: true },
    })
    const driver = newId()
    await company.owner.call(channelsApi.saveDriver, {
      params: { id: driver },
      body: { name: 'Sami', expires: { rider_permit: '2027-06-01' } },
    })
    await company.owner.call(channelsApi.duty, { params: { id: driver }, body: { on: true } })
    await company.owner.call(channelsApi.duty, { params: { id: driver }, body: { on: false } })
    const orderId = await order()
    await watch()
    expect((await delivery(orderId))?.courier?.state).toBe('booked')
  })

  it('is counted in the order’s profit and its invoice is checked', async () => {
    const orderId = await order()
    await book(orderId)
    await minutes(30)
    const reference = (await delivery(orderId))?.courier?.reference ?? ''
    const costs = () =>
      company.owner.call(channelsApi.courierCosts, { query: { from: '2027-01-01', to: '2027-01-02' } })
    const row = (await costs()).find((r) => r.reference === reference)
    expect(row).toMatchObject({ courierFils: 1_500, invoicedFils: null })
    expect(row?.salesFils).toBeGreaterThan(0)
    expect(row?.profitFils).toBe((row?.salesFils ?? 0) - (row?.foodFils ?? 0) - 1_500)

    const check = (number: string, lines: { reference: string; amount: string }[]) =>
      company.owner.call(channelsApi.checkCourierInvoice, {
        params: { id: courier },
        body: { invoiceId: newId(), number, lines },
      })
    const first = await check('INV-1', [
      { reference, amount: '18.00' },
      { reference: 'NOT-OURS', amount: '15.00' },
    ])
    expect(first.matched).toBe(0)
    expect(first.differences).toEqual([
      { reference, problem: 'amount', billedFils: 1_800, expectedFils: 1_500 },
      { reference: 'NOT-OURS', problem: 'unknown', billedFils: 1_500, expectedFils: null },
    ])
    expect((await costs()).find((r) => r.reference === reference)).toMatchObject({
      invoiceNumber: 'INV-1',
      invoicedFils: 1_800,
    })
    const again = await check('INV-2', [{ reference, amount: '15.00' }])
    expect(again.differences).toMatchObject([{ problem: 'billed_before' }])
  })
})

describe('the practice courier', () => {
  it('is refused on a live system', async () => {
    const config = t.app.services.config
    const env = config.env
    const practice = () => t.as(company, (ctx) => courierFor(ctx, { id: courier, provider: 'practice' }))
    expect(await practice()).not.toBeNull()
    config.env = 'production'
    try {
      expect(await practice()).toBeNull()
    } finally {
      config.env = env
    }
  })
})

describe('a courier company of the restaurant’s own', () => {
  const save = (id: string, provider: string, fields: Record<string, string>) =>
    company.owner.call(channelsApi.saveCourier, {
      params: { id },
      body: { name: 'Riders', provider, fields, auto: false, active: false },
    })

  it('asks for everything and keeps the secret sealed on this server', async () => {
    const id = newId()
    const fields = {
      clientId: 'id',
      clientSecret: 'secret-token',
      pickupName: 'Counter',
      pickupPhone: '+971500000001',
      fee: '15.00',
    }
    await expect(save(id, 'jeebly', {})).rejects.toMatchObject({ code: 'courier_partner_only' })
    await expect(save(id, 'quiqup', { clientId: 'id' })).rejects.toMatchObject({
      code: 'connection_incomplete',
    })
    await save(id, 'quiqup', fields)
    const list = await company.owner.call(channelsApi.couriers)
    expect(list.find((c) => c.id === id)).toMatchObject({
      usable: true,
      saved: ['clientSecret'],
      values: { environment: 'production', city: 'Dubai', fee: '15.00' },
    })
    const rows = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('channels.courierConnection').selectAll().execute(),
    )
    expect(JSON.stringify([list, rows])).not.toContain('secret-token')
    const companies = await company.owner.call(channelsApi.courierCompanies)
    expect(companies.map((c) => c.id)).toContain('carriyo')
  })
})

describe('choosing among several couriers', () => {
  const add = (name: string, over: Record<string, unknown>) =>
    company.owner.call(channelsApi.saveCourier, {
      params: { id: newId() },
      body: { name, provider: 'practice', auto: false, active: true, ...over },
    })

  it('compares them by the rule, leaves out one that does not go there, and books the first', async () => {
    await add('Slow and preferred', { etaMinutes: 60, priority: 1 })
    await add('Quick', { etaMinutes: 10, priority: 5 })
    await add('Elsewhere', { areas: ['Marina'] })
    const orderId = await order()
    await company.owner.call(channelsApi.saveCourierRule, { body: { rule: 'fastest' } })
    const compared = await company.owner.call(channelsApi.courierOffers, { params: { id: orderId } })
    expect(compared.offers[0]).toMatchObject({ name: 'Quick', etaMinutes: 10, feeFils: 1_500 })
    expect(compared.offers.at(-1)).toMatchObject({ name: 'Elsewhere', feeFils: null, reason: 'area' })
    // A price nobody saw is not booked.
    await expect(
      company.owner.call(channelsApi.bookBestCourier, { params: { id: orderId }, body: { upToFils: 100 } }),
    ).rejects.toMatchObject({ code: 'courier_nobody' })
    await expect(
      company.owner.call(channelsApi.bookBestCourier, { params: { id: orderId }, body: { upToFils: 1_500 } }),
    ).resolves.toEqual({ courierName: 'Quick', feeFils: 1_500 })
    expect((await delivery(orderId))?.courier).toMatchObject({ courierName: 'Quick', costFils: 1_500 })
  })
})
