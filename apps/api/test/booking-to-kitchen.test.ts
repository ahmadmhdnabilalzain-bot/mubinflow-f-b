import { type Allergen, BookingRules, floorApi, orderingApi, reservationsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ticketsForPrint } from '../src/modules/ordering/index.ts'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { giveTrn } from './payments-fixture.ts'

// An allergy told when the table was booked, followed to the order, the kitchen screen and the paper.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const TODAY = '2027-01-01'

async function venue() {
  // Friday 1 January 2027, 12:00 in Dubai.
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  const owner = company.owner
  await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 4, seats: 4 }] } })
  await owner.call(reservationsApi.saveRules, { body: BookingRules.parse({ online: true }) })
  const tables = (await owner.call(floorApi.listTables)).map((x) => x.id)

  const book = (extra: object = {}) =>
    owner.call(reservationsApi.book, {
      body: {
        date: TODAY,
        time: '20:00',
        partySize: 2,
        name: 'Layla',
        phone: '0501112233',
        allergies: ['tree_nuts'] as Allergen[],
        notes: 'Carries an EpiPen',
        ...extra,
      },
    })
  const act = async (id: string, action: 'arrive' | 'seat', tableIds?: string[]) => {
    const after = await owner.call(reservationsApi.setStatus, {
      params: { id },
      body: { action, ...(tableIds ? { tableIds } : {}) },
    })
    await t.drainEvents()
    return after
  }
  const orderAt = async (tableId: string) => {
    const found = (await owner.call(orderingApi.board)).orders.find((o) => o.tableIds.includes(tableId))
    return found ? owner.call(orderingApi.order, { params: { id: found.id } }) : null
  }
  const cashew = () => ({
    menuItemId: menu.items.margherita,
    qty: 1_000,
    options: [{ optionId: menu.options['Cashew pesto'] ?? '', qty: 1 }],
  })
  const add = (orderId: string, extra: object = {}) =>
    owner.call(orderingApi.addLines, {
      params: { id: orderId },
      body: { lines: [{ ...cashew(), ...extra }], send: true },
    })
  return { company, owner, menu, tables, book, act, orderAt, add }
}

const heard = { allergies: ['tree_nuts'], note: 'Carries an EpiPen' }

describe('what else the booking says', () => {
  it('reaches the waiter: the occasion beside the note', async () => {
    const v = await venue()
    const booked = await v.book({ occasion: 'birthday' })
    const here = await v.act(booked.id, 'arrive')
    const order = await v.orderAt(here.tableIds[0] as string)
    expect(order?.note).toBe('Birthday · عيد ميلاد\nCarries an EpiPen')
  })
})

describe('an allergy noted on a booking', () => {
  it('is on the order when the party arrives, stops the dish, and is on the ticket and the paper', async () => {
    const v = await venue()
    const booked = await v.book()
    const here = await v.act(booked.id, 'arrive')
    const order = await v.orderAt(here.tableIds[0] as string)
    expect(order).toMatchObject(heard)

    await expect(v.add(order?.id ?? '')).rejects.toMatchObject({ code: 'allergy' })
    await v.add(order?.id ?? '', { confirmAllergy: true })
    const board = await v.owner.call(orderingApi.kitchen, { query: {} })
    const [ticket] = board.tickets.filter((k) => k.orderId === order?.id)
    expect(ticket).toMatchObject({
      allergies: ['tree_nuts'],
      unseenAllergies: ['tree_nuts'],
      note: 'Carries an EpiPen',
    })
    const paper = await t.as(v.company, (ctx) => ticketsForPrint(ctx, [ticket?.id ?? '']))
    expect(paper[0]).toMatchObject({ allergies: ['tree_nuts'], note: 'Carries an EpiPen' })
  })

  it('gets there from the waiting list', async () => {
    const v = await venue()
    const waiting = await v.owner.call(reservationsApi.addToWaitlist, {
      body: { partySize: 2, name: 'Sam', phone: '0509998877', allergies: ['tree_nuts'] },
    })
    await v.act(waiting.id, 'seat', [v.tables[0] as string])
    expect(await v.orderAt(v.tables[0] as string)).toMatchObject({ allergies: ['tree_nuts'] })
  })

  it('gets there when the party arrives before it has a table', async () => {
    const v = await venue()
    const booked = await v.book({ time: '13:00' })
    await t.as(v.company, (ctx) =>
      ctx.tx
        .updateTable('reservations.reservation')
        .set({ tableIds: [] })
        .where('id', '=', booked.id)
        .execute(),
    )
    await v.act(booked.id, 'arrive')
    await v.act(booked.id, 'seat', [v.tables[1] as string])
    expect(await v.orderAt(v.tables[1] as string)).toMatchObject(heard)
  })

  it('adds to an order that is already open and drops nothing', async () => {
    const v = await venue()
    const booked = await v.book()
    const table = booked.tableIds[0] as string
    const first = await v.owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [table] },
    })
    await v.owner.call(orderingApi.updateOrder, {
      params: { id: first.id },
      body: { allergies: ['milk'], note: 'Birthday' },
    })
    await v.act(booked.id, 'seat')
    expect(await v.orderAt(table)).toMatchObject({
      id: first.id,
      allergies: ['milk', 'tree_nuts'],
      note: 'Birthday\nCarries an EpiPen',
    })
  })

  it('still arrives when it is written after the party sat down, once', async () => {
    const v = await venue()
    const booked = await v.book({ allergies: [], notes: null })
    const here = await v.act(booked.id, 'arrive')
    const table = here.tableIds[0] as string
    const write = () =>
      v.owner.call(reservationsApi.change, {
        params: { id: booked.id },
        body: { allergies: ['tree_nuts'], notes: 'Carries an EpiPen' },
      })
    await write()
    await write()
    await t.drainEvents()
    expect(await v.orderAt(table)).toMatchObject(heard)
    // Taking it off the booking does not take it off a table that is eating.
    await v.owner.call(reservationsApi.change, { params: { id: booked.id }, body: { allergies: [] } })
    await t.drainEvents()
    expect(await v.orderAt(table)).toMatchObject(heard)
  })

  it('is on a practice order when the party is seated by somebody practising', async () => {
    const v = await venue()
    const booked = await v.book()
    await v.owner.call(orderingApi.startPractice, { body: {} })
    const here = await v.act(booked.id, 'arrive')
    const order = await v.orderAt(here.tableIds[0] as string)
    expect(order).toMatchObject({ ...heard, practice: true })
  })

  it('comes with a booking made online', async () => {
    const v = await venue()
    const made = await t.anonymous().call(reservationsApi.onlineBook, {
      params: { branchId: v.company.branchId },
      body: {
        date: TODAY,
        time: '20:00',
        partySize: 2,
        name: 'Noor',
        phone: '0505554433',
        language: 'en',
        allergies: ['peanuts'],
        allergyConsent: true,
        requestKey: crypto.randomUUID(),
      },
    })
    expect(made.booking.status).toBe('booked')
    const day = await v.owner.call(reservationsApi.day, { query: { date: TODAY } })
    expect(day.reservations[0]?.allergies).toEqual(['peanuts'])
  })
})
