import { type OrderGuest, type OrderLineRequest, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { openForReservation } from './application/events.ts'
import { applyPayment, placeGuestOrder, repeatAndSend } from './index.ts'

/** Every way an allergy could get lost or be passed over between the table and the plate. */

const guests = new Map<string, OrderGuest>()
vi.mock('../guests/index.ts', async (original) => ({
  ...(await original<typeof import('../guests/index.ts')>()),
  guestForOrder: async (_ctx: unknown, id: string) => guests.get(id) ?? null,
}))

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client & { userId: string }
let kitchen: Client & { userId: string }

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true })
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  kitchen = await t.person(company, 'kitchen', { name: 'Chef' })
  await t.drainEvents()
})
afterAll(() => t.close())
beforeEach(async () => {
  guests.clear()
  await t.drainEvents()
  await t.as(company, async (ctx) => {
    await ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute()
    await ctx.tx
      .updateTable('ordering.ticket')
      .set({ state: 'served', servedAt: ctx.now.toISOString() })
      .execute()
  })
})

const item = (menuItemId: string, extra: Partial<OrderLineRequest> = {}): OrderLineRequest => ({
  menuItemId,
  qty: 1_000,
  ...extra,
})
const cashewPizza = (extra: Partial<OrderLineRequest> = {}) =>
  item(menu.items.margherita, {
    options: [{ optionId: menu.options['Cashew pesto'] ?? '', qty: 1 }],
    ...extra,
  })

const open = (table: string) =>
  waiter.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [table] } })
const add = (orderId: string, lines: OrderLineRequest[], send = true) =>
  waiter.call(orderingApi.addLines, { params: { id: orderId }, body: { lines, send } })
const get = (orderId: string) => waiter.call(orderingApi.order, { params: { id: orderId } })
const tell = (orderId: string, allergies: ('tree_nuts' | 'milk')[]) =>
  waiter.call(orderingApi.updateOrder, { params: { id: orderId }, body: { allergies } })
const board = () => kitchen.call(orderingApi.kitchen, { query: {} })
const ticketsOf = async (orderId: string) => (await board()).tickets.filter((k) => k.orderId === orderId)
const first = async (orderId: string) => {
  const [ticket] = await ticketsOf(orderId)
  if (!ticket) throw new Error('no ticket')
  return ticket
}
const bump = (id: string, from: 'new' | 'preparing' | 'ready', sawAllergies?: ('tree_nuts' | 'milk')[]) =>
  kitchen.call(orderingApi.bumpTicket, { params: { id }, body: { from, sawAllergies } })
const move = (
  orderId: string,
  body: { lineIds: string[]; toTableId?: string; toOrderId?: string; confirmAllergy?: boolean },
) => waiter.call(orderingApi.moveLines, { params: { id: orderId }, body })

const nutGuest = (id: string): OrderGuest => ({
  id,
  name: 'Layla',
  regularNumber: '7',
  vip: false,
  visits: 3,
  allergies: [{ allergen: 'tree_nuts', note: null }],
  avoids: [],
  note: null,
  blocked: false,
})

describe('moving and merging (A2)', () => {
  it('keeps the allergy and the note when everything moves to another table', async () => {
    const one = await open(tables.T1)
    await tell(one.id, ['tree_nuts'])
    await waiter.call(orderingApi.updateOrder, { params: { id: one.id }, body: { note: 'Window side' } })
    const view = await add(one.id, [item(menu.items.latte)])
    const two = await open(tables.T2)
    await add(two.id, [item(menu.items.latte)])
    const merged = await move(one.id, { lineIds: view.lines.map((l) => l.id), toOrderId: two.id })
    expect(merged.to.allergies).toEqual(['tree_nuts'])
    expect(merged.to.note).toContain('Window side')
    expect((await first(two.id)).allergies).toEqual(['tree_nuts'])
    await expect(add(two.id, [cashewPizza()])).rejects.toMatchObject({ code: 'allergy' })
  })

  it('carries the allergy along when only some items move, as nobody knows who moved', async () => {
    const one = await open(tables.T1)
    await tell(one.id, ['tree_nuts'])
    const view = await add(one.id, [item(menu.items.latte), item(menu.items.margherita)])
    const moved = await move(one.id, { lineIds: [view.lines[0]?.id ?? ''], toTableId: tables.T2 })
    expect(moved.from.allergies).toEqual(['tree_nuts'])
    expect(moved.to.allergies).toEqual(['tree_nuts'])
    await expect(add(moved.to.id, [cashewPizza()])).rejects.toMatchObject({ code: 'allergy' })
  })

  it('takes the guest with the party, so the profile still speaks', async () => {
    const id = crypto.randomUUID()
    guests.set(id, nutGuest(id))
    const placed = await t.as(company, (ctx) =>
      placeGuestOrder(ctx, { tableId: tables.T1, guestId: id, lines: [item(menu.items.latte)] }),
    )
    const moved = await move(placed.orderId, { lineIds: placed.lineIds, toTableId: tables.T2 })
    expect(moved.to.guest?.name).toBe('Layla')
    expect(moved.to.allergies).toEqual(['tree_nuts'])
  })

  it('asks before bringing a dish to a table that is allergic to it', async () => {
    const one = await open(tables.T1)
    const view = await add(one.id, [cashewPizza()])
    const two = await open(tables.T2)
    await tell(two.id, ['tree_nuts'])
    const lineIds = view.lines.map((l) => l.id)
    await expect(move(one.id, { lineIds, toOrderId: two.id })).rejects.toMatchObject({
      code: 'allergy',
      details: { lines: [{ name: 'Margherita', allergens: ['tree_nuts'] }] },
    })
    expect((await get(one.id)).lines).toHaveLength(1)
    const moved = await move(one.id, { lineIds, toOrderId: two.id, confirmAllergy: true })
    expect(moved.to.lines[0]).toMatchObject({ allergyConfirmedBy: 'Sara' })
  })

  it('asks when the allergy arriving meets a dish already waiting there', async () => {
    const one = await open(tables.T1)
    await tell(one.id, ['tree_nuts'])
    const view = await add(one.id, [item(menu.items.latte)])
    const two = await open(tables.T2)
    await add(two.id, [cashewPizza()])
    await expect(
      move(one.id, { lineIds: view.lines.map((l) => l.id), toOrderId: two.id }),
    ).rejects.toMatchObject({ code: 'allergy' })
  })
})

describe('two screens changing one table (A3)', () => {
  it('adds and removes allergies one by one, so neither screen wipes the other', async () => {
    const order = await open(tables.T1)
    const save = (body: Record<string, unknown>) =>
      waiter.call(orderingApi.updateOrder, { params: { id: order.id }, body })
    await save({ allergies: ['tree_nuts'] })
    // A second screen, opened before that, knows nothing of the nuts.
    await save({ allergies: ['milk'] })
    await save({ note: 'Birthday', noteWas: null })
    expect((await get(order.id)).allergies.sort()).toEqual(['milk', 'tree_nuts'])
    await save({ removeAllergies: ['milk'] })
    expect((await get(order.id)).allergies).toEqual(['tree_nuts'])
  })

  it('does not write a note over one it never saw', async () => {
    const order = await open(tables.T1)
    const save = (note: string, noteWas: string | null) =>
      waiter.call(orderingApi.updateOrder, { params: { id: order.id }, body: { note, noteWas } })
    await save('No nuts for the child', null)
    await expect(save('Birthday', null)).rejects.toMatchObject({ code: 'note_changed' })
    await save('No nuts for the child. Birthday', 'No nuts for the child')
    expect((await get(order.id)).note).toBe('No nuts for the child. Birthday')
  })
})

describe('the kitchen has to say it saw the allergy (A4)', () => {
  it('lets no tap move a dish on before that', async () => {
    const order = await open(tables.T1)
    await tell(order.id, ['milk'])
    await add(order.id, [item(menu.items.latte, { confirmAllergy: true })])
    const ticket = await first(order.id)
    expect(ticket.unseenAllergies).toEqual(['milk'])
    const line = ticket.lines[0]?.id ?? ''
    const tap = () => kitchen.call(orderingApi.bumpLine, { params: { id: line }, body: { ready: true } })
    await expect(tap()).rejects.toMatchObject({ code: 'allergy_unseen' })
    await expect(bump(ticket.id, 'new')).rejects.toMatchObject({ code: 'allergy_unseen' })
    await bump(ticket.id, 'new', ['milk'])
    expect(await first(order.id)).toMatchObject({
      state: 'preparing',
      unseenAllergies: [],
      allergySeenBy: 'Chef',
    })
    await tap()
    const log = await company.owner.call(orderingApi.historyDetail, { params: { id: order.id } })
    expect(log.log.map((l) => l.action)).toContain('ordering.allergy_seen')
  })

  it('asks again when an allergy is told while the dish is being made', async () => {
    const order = await open(tables.T1)
    await add(order.id, [cashewPizza()])
    const { id } = await first(order.id)
    await bump(id, 'new')
    await tell(order.id, ['tree_nuts'])
    const ticket = await first(order.id)
    expect(ticket.unseenAllergies).toEqual(['tree_nuts'])
    expect(ticket.lines[0]?.allergyConflicts).toEqual(['tree_nuts'])
    await expect(bump(id, 'preparing')).rejects.toMatchObject({ code: 'allergy_unseen' })
    // Saying so does not call the dish ready.
    await bump(id, 'preparing', ['tree_nuts'])
    expect(await first(order.id)).toMatchObject({ state: 'preparing', unseenAllergies: [] })
  })

  it('brings ready food back before the kitchen when an allergy is told late', async () => {
    const order = await open(tables.T1)
    await add(order.id, [cashewPizza()])
    const { id } = await first(order.id)
    await bump(id, 'new')
    await bump(id, 'preparing')
    await tell(order.id, ['tree_nuts'])
    expect(await first(order.id)).toMatchObject({ state: 'ready', unseenAllergies: ['tree_nuts'] })
    await expect(waiter.call(orderingApi.serve, { params: { id: order.id } })).rejects.toMatchObject({
      code: 'allergy_unseen',
    })
    await expect(
      waiter.call(orderingApi.bumpTicket, {
        params: { id },
        body: { from: 'ready', sawAllergies: ['tree_nuts'] },
      }),
    ).rejects.toMatchObject({ status: 403 })
    await bump(id, 'ready', ['tree_nuts'])
    expect(await ticketsOf(order.id)).toHaveLength(0)
    await waiter.call(orderingApi.serve, { params: { id: order.id } })
  })
})

describe('other ways round the question', () => {
  it('counts a yes only for the allergens the person was shown', async () => {
    const order = await open(tables.T1)
    await tell(order.id, ['milk', 'tree_nuts'])
    await expect(
      add(order.id, [cashewPizza({ confirmAllergy: true, sawAllergens: ['milk'] })]),
    ).rejects.toMatchObject({ code: 'allergy' })
    await add(order.id, [cashewPizza({ confirmAllergy: true, sawAllergens: ['milk', 'tree_nuts'] })])
  })

  it('asks again on a repeated round when there is a new allergy', async () => {
    const order = await open(tables.T1)
    await add(order.id, [cashewPizza()])
    await tell(order.id, ['tree_nuts'])
    const repeat = (confirmAllergy: boolean) =>
      waiter.call(orderingApi.repeatRound, { params: { id: order.id }, body: { confirmAllergy } })
    await expect(repeat(false)).rejects.toMatchObject({ code: 'allergy' })
    const view = await repeat(true)
    expect(view.lines.at(-1)).toMatchObject({ state: 'draft', allergyConfirmedBy: 'Sara' })
  })

  it('asks the waiter before accepting a guest’s dish when the allergy was told in between', async () => {
    const placed = await t.as(company, (ctx) =>
      placeGuestOrder(ctx, { tableId: tables.T1, lines: [cashewPizza()], hold: true }),
    )
    await tell(placed.orderId, ['tree_nuts'])
    const accept = (confirmAllergy: boolean) =>
      waiter.call(orderingApi.acceptGuestLines, {
        params: { id: placed.orderId },
        body: { accept: true, confirmAllergy },
      })
    await expect(accept(false)).rejects.toMatchObject({ code: 'allergy' })
    const view = await accept(true)
    expect(view.lines[0]).toMatchObject({ state: 'sent', allergyConfirmedBy: 'Sara' })
  })

  it('writes the allergy of a second phone at the table onto the order', async () => {
    const order = await open(tables.T1)
    await add(order.id, [item(menu.items.latte)])
    await t.as(company, (ctx) =>
      placeGuestOrder(ctx, { tableId: tables.T1, allergic: ['tree_nuts'], lines: [item(menu.items.latte)] }),
    )
    expect((await get(order.id)).allergies).toEqual(['tree_nuts'])
    await expect(add(order.id, [cashewPizza()])).rejects.toMatchObject({ code: 'allergy' })
  })

  it('keeps the allergy of a booked guest who joins a table that already has a guest', async () => {
    const seated = crypto.randomUUID()
    const booked = crypto.randomUUID()
    guests.set(seated, { ...nutGuest(seated), name: 'Huda', allergies: [] })
    guests.set(booked, nutGuest(booked))
    const placed = await t.as(company, (ctx) =>
      placeGuestOrder(ctx, { tableId: tables.T1, guestId: seated, lines: [item(menu.items.latte)] }),
    )
    await t.as(company, (ctx) =>
      openForReservation(ctx, {
        reservationId: crypto.randomUUID(),
        tableIds: [tables.T1],
        partySize: 2,
        name: 'Layla',
        guestId: booked,
      } as Parameters<typeof openForReservation>[1]),
    )
    expect((await get(placed.orderId)).allergies).toEqual(['tree_nuts'])
  })

  it('flags a dish the kitchen gets only when it is paid for', async () => {
    const order = await open(tables.T1)
    const view = await add(order.id, [cashewPizza()], false)
    await tell(order.id, ['tree_nuts'])
    const check = view.checks[0]
    await t.as(company, (ctx) =>
      applyPayment(ctx, check?.id ?? '', {
        paymentId: crypto.randomUUID(),
        method: 'card',
        amountFils: check?.openFils ?? 0,
        tipFils: 0,
      }),
    )
    const ticket = await first(order.id)
    expect(ticket.lines[0]?.allergyConflicts).toEqual(['tree_nuts'])
    expect(ticket.unseenAllergies).toEqual(['tree_nuts'])
  })
})

describe('unsent dishes that were already on the order', () => {
  it('can be confirmed together with new ones, instead of asking for ever', async () => {
    const order = await open(tables.T1)
    await add(order.id, [cashewPizza()], false)
    await tell(order.id, ['tree_nuts'])
    const send = (confirmAllergy: boolean) =>
      waiter.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [item(menu.items.latte)], send: true, confirmAllergy },
      })
    await expect(send(false)).rejects.toMatchObject({ code: 'allergy' })
    const view = await send(true)
    expect(view.lines.map((l) => l.state)).toEqual(['sent', 'sent'])
  })
})

describe('the bar’s one-tap repeat', () => {
  it('does not send a waiting dish past an allergy told since', async () => {
    const order = await open(tables.T1)
    await add(order.id, [item(menu.items.latte)])
    await add(order.id, [cashewPizza()], false)
    await tell(order.id, ['tree_nuts'])
    await expect(t.as(company, (ctx) => repeatAndSend(ctx, order.id))).rejects.toMatchObject({
      code: 'allergy',
    })
    expect((await get(order.id)).lines.map((l) => l.state)).toEqual(['sent', 'draft'])
  })
})

describe('the dishes of a set meal, each on its own ticket', () => {
  const lunch = () =>
    item(menu.items.lunch, {
      choices: [
        { stepId: menu.steps.main, menuItemId: menu.items.margherita, options: [] },
        {
          stepId: menu.steps.drink,
          menuItemId: menu.items.latte,
          options: [{ optionId: menu.options['Full fat'] ?? '', qty: 1 }],
        },
      ],
    })
  const warnedOf = async (orderId: string) =>
    Object.fromEntries(
      (await ticketsOf(orderId)).flatMap((k) => k.lines.map((l) => [l.name, l.allergyConflicts.toSorted()])),
    )

  it('warn of what is in that dish, not of what is in the others', async () => {
    const order = await open(tables.T1 ?? '')
    await add(order.id, [lunch()])
    await waiter.call(orderingApi.updateOrder, {
      params: { id: order.id },
      body: { allergies: ['gluten', 'milk'] },
    })
    // The pizza has both; the latte has milk and no gluten.
    expect(await warnedOf(order.id)).toEqual({ Margherita: ['gluten', 'milk'], Latte: ['milk'] })
  })

  it('and say the same after the set was moved to another table', async () => {
    const order = await open(tables.T1 ?? '')
    await waiter.call(orderingApi.updateOrder, { params: { id: order.id }, body: { allergies: ['gluten'] } })
    const added = await add(order.id, [{ ...lunch(), confirmAllergy: true }])
    const moved = await move(order.id, {
      lineIds: added.lines.map((l) => l.id),
      toTableId: tables.T2 ?? '',
      confirmAllergy: true,
    })
    const other = (await waiter.call(orderingApi.board)).orders.find((o) =>
      o.tableIds.includes(tables.T2 ?? ''),
    )
    expect(moved).toBeDefined()
    expect(await warnedOf(other?.id ?? '')).toEqual({ Margherita: ['gluten'], Latte: [] })
  })
})
