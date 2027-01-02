import { guestOrderingApi as api, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { forgetStatedAllergies } from './application/stated-allergies.ts'
import { applyPayment } from './index.ts'

/** A guest who was never here says what they are allergic to, and it counts like a waiter's entry (audit 4, O24). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  await company.owner.call(api.saveSettings, {
    body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true },
  })
})
afterAll(() => t.close())

const nutPizza = (confirmAllergy = false) => ({
  menuItemId: menu.items.margherita,
  qty: 1_000,
  options: [{ optionId: menu.options['Cashew pesto'] ?? '' }, { optionId: menu.options.Regular ?? '' }],
  confirmAllergy,
})
const latte = () => ({
  menuItemId: menu.items.latte,
  qty: 1_000,
  options: [{ optionId: menu.options['Full fat'] ?? '' }],
})
const orderOn = async (table: string) => {
  const found = (await company.owner.call(orderingApi.board)).orders.find((o) => o.tableIds.includes(table))
  return company.owner.call(orderingApi.order, { params: { id: found?.id ?? '' } })
}
const told = { allergies: ['tree_nuts' as const], allergyConsent: true as const }

describe('an allergy a first-time guest states', () => {
  it('stops the dish until they say yes, and is on the order, the ticket and the waiter’s screen', async () => {
    const guest = await phoneAt(t, company, tables.T1 ?? '')
    await expect(guest.call(api.send, { body: { lines: [nutPizza()], ...told } })).rejects.toMatchObject({
      code: 'allergy',
    })
    await guest.call(api.send, { body: { lines: [nutPizza(true)], ...told } })
    const order = await orderOn(tables.T1 ?? '')
    expect(order.allergies).toEqual(['tree_nuts'])
    const kitchen = await company.owner.call(orderingApi.kitchen, { query: {} })
    const ticket = kitchen.tickets.find((k) => k.orderId === order.id)
    expect(ticket).toMatchObject({ allergies: ['tree_nuts'], unseenAllergies: ['tree_nuts'] })
    // What a waiter adds afterwards is checked against it, as against one they typed themselves.
    await expect(
      company.owner.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [nutPizza()], send: true },
      }),
    ).rejects.toMatchObject({ code: 'allergy' })
  })

  it('is not taken without their consent', async () => {
    const guest = await phoneAt(t, company, tables.T2 ?? '')
    await expect(
      guest.call(api.send, { body: { lines: [latte()], allergies: ['tree_nuts'] } }),
    ).rejects.toMatchObject({ status: 422 })
  })

  it('stays while the food is made, also when paid first, and is forgotten a day after', async () => {
    const guest = await phoneAt(t, company, tables.T3 ?? '')
    await guest.call(api.send, { body: { lines: [latte()], ...told } })
    const order = await orderOn(tables.T3 ?? '')
    for (const check of order.checks) {
      await t.as(company, (ctx) =>
        applyPayment(ctx, check.id, {
          paymentId: crypto.randomUUID(),
          method: 'cash',
          amountFils: check.openFils,
          tipFils: 0,
        }),
      )
    }
    const read = () => company.owner.call(orderingApi.order, { params: { id: order.id } })
    const forget = () => t.as(company, (ctx) => forgetStatedAllergies(ctx))
    await forget()
    expect((await read()).allergies).toEqual(['tree_nuts'])
    t.clock.advance({ hours: 25 })
    await forget()
    expect((await read()).allergies).toEqual([])
  })

  it('is kept where a waiter wrote it down too', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const guest = await phoneAt(t, company, tables.T4 ?? '')
    await guest.call(api.send, { body: { lines: [latte()], ...told } })
    const order = await orderOn(tables.T4 ?? '')
    await company.owner.call(orderingApi.updateOrder, {
      params: { id: order.id },
      body: { allergies: ['tree_nuts'] },
    })
    await company.owner.call(orderingApi.cancelOrder, {
      params: { id: order.id },
      body: { reason: 'Left', made: false },
    })
    t.clock.advance({ hours: 25 })
    await t.as(company, (ctx) => forgetStatedAllergies(ctx))
    expect((await company.owner.call(orderingApi.order, { params: { id: order.id } })).allergies).toEqual([
      'tree_nuts',
    ])
  })
})

describe('an allergy said after ordering', () => {
  const pesto = () => nutPizza()
  const kitchenTicket = async (orderId: string) =>
    (await company.owner.call(orderingApi.kitchen, { query: {} })).tickets.find((k) => k.orderId === orderId)
  /** One row per person told, so the events are counted rather than the rows. */
  const waiterNews = async (orderId: string) => {
    const rows = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select(['link', 'params', 'userId'])
        .where('kind', 'like', 'ordering.guest_allergy%')
        .where('link', '=', `/pos/order/${orderId}`)
        .execute(),
    )
    return rows.filter((r) => r.userId === rows[0]?.userId)
  }

  it('reaches the running order, the ticket and the waiter at once', async () => {
    const guest = await phoneAt(t, company, tables.T5 ?? '')
    await guest.call(api.send, { body: { lines: [pesto()] } })
    const order = await orderOn(tables.T5 ?? '')
    expect(order.allergies).toEqual([])

    await expect(guest.call(api.allergies, { body: told })).resolves.toEqual({ told: true, served: [] })

    expect((await orderOn(tables.T5 ?? '')).allergies).toEqual(['tree_nuts'])
    const ticket = await kitchenTicket(order.id)
    expect(ticket).toMatchObject({ unseenAllergies: ['tree_nuts'] })
    // The cook cannot move it on without saying they saw it.
    await expect(
      company.owner.call(orderingApi.bumpTicket, {
        params: { id: ticket?.id ?? '' },
        body: { from: 'new' },
      }),
    ).rejects.toMatchObject({ code: 'allergy_unseen' })
    expect(await waiterNews(order.id)).toHaveLength(1)
    // Said twice, the staff are told once.
    await guest.call(api.allergies, { body: told })
    expect(await waiterNews(order.id)).toHaveLength(1)
  })

  it('names what is already on the table and may hold it', async () => {
    const guest = await phoneAt(t, company, tables.T6 ?? '')
    await guest.call(api.send, { body: { lines: [pesto()] } })
    const order = await orderOn(tables.T6 ?? '')
    const ticket = await kitchenTicket(order.id)
    for (const from of ['new', 'preparing', 'ready'] as const) {
      await company.owner.call(orderingApi.bumpTicket, { params: { id: ticket?.id ?? '' }, body: { from } })
    }
    const answer = await guest.call(api.allergies, { body: told })
    expect(answer).toMatchObject({ told: true, served: [{ name: 'Margherita' }] })
    const [news] = await waiterNews(order.id)
    expect(JSON.stringify(news?.params)).toContain('Margherita')
  })

  it('has nothing to reach before anybody ordered, and needs consent', async () => {
    const guest = await phoneAt(t, company, tables.B1 ?? '')
    await expect(guest.call(api.allergies, { body: told })).resolves.toEqual({ told: false, served: [] })
    await expect(
      guest.call(api.allergies, { body: { allergies: ['tree_nuts'] } as never }),
    ).rejects.toMatchObject({ status: 422 })
  })
})
