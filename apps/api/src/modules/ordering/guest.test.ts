import {
  guestOrderingApi as api,
  catalogApi,
  channelsApi,
  complianceApi,
  floorApi,
  type GuestLineInput,
  type GuestSettings,
  guestsApi,
  identityApi,
  orderingApi,
  paymentsApi,
  type ShopSettings,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { kioskVisitor, phoneAt, scanCode, shopVisitor, tableCode } from '../../../test/guest-fixture.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { applyPayment } from './index.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

// Every test has its own restaurant.
beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company({ alcoholLicensed: true })
  await company.owner.call(complianceApi.saveServing, { body: { alcoholSelfOrder: 'allow' } })
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
})

const dish = (item: keyof SeededMenu['items'], extra: Partial<GuestLineInput> = {}): GuestLineInput => ({
  menuItemId: menu.items[item],
  qty: 1_000,
  ...extra,
})
const latte = (extra: Partial<GuestLineInput> = {}) =>
  dish('latte', { options: [{ optionId: menu.options['Full fat'] ?? '' }], ...extra })
const pizza = (extra: Partial<GuestLineInput> = {}) =>
  dish('margherita', { options: [{ optionId: menu.options.Regular ?? '' }], ...extra })

const settings = (change: Partial<GuestSettings>) =>
  company.owner.call(api.saveSettings, {
    body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true, ...change },
  })
const phone = (table: keyof typeof tables = 'T1') => phoneAt(t, company, tables[table])
const send = (who: Awaited<ReturnType<typeof phone>>, lines = [latte()], extra = {}) =>
  who.call(api.send, { body: { lines, ...extra } })
const state = (who: Awaited<ReturnType<typeof phone>>) => who.call(api.state)
const board = async () => (await company.owner.call(orderingApi.board)).orders
const orderOf = async (table: keyof typeof tables) => {
  const found = (await board()).find((o) => o.tableIds.includes(tables[table]))
  if (!found) throw new Error('No order on this table')
  return company.owner.call(orderingApi.order, { params: { id: found.id } })
}
const payAll = async (table: keyof typeof tables) => {
  const order = await orderOf(table)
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
}
const waiterOpens = (table: keyof typeof tables) =>
  company.owner.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [tables[table]] } })

describe('a guest orders from the table', () => {
  it('goes straight to the kitchen and onto the bill the waiter sees', async () => {
    const guest = await phone()
    const sent = await send(guest, [pizza({ note: 'Well done' }), latte()], { name: 'Layla' })
    expect(sent.waiting).toBe(false)

    const order = await orderOf('T1')
    expect(order).toMatchObject({ channel: 'table_qr', waiterName: null, tableNames: ['T1'] })
    expect(order.lines.map((l) => [l.name, l.state, l.kitchen])).toEqual([
      ['Margherita', 'sent', 'new'],
      ['Latte', 'sent', 'new'],
    ])
    const kitchen = await company.owner.call(orderingApi.kitchen, { query: {} })
    expect(kitchen.tickets.flatMap((ticket) => ticket.lines).map((l) => l.note)).toContain('Well done')

    const seen = await state(guest)
    expect(seen).toMatchObject({ visit: 'open', mode: 'order', blocked: null, name: 'Layla' })
    expect(seen.order?.lines.map((l) => [l.name, l.status, l.mine, l.note])).toEqual([
      ['Margherita', 'received', true, 'Well done'],
      ['Latte', 'received', true, null],
    ])
    expect(seen.order?.totals.totalFils).toBe(6_500)
  })

  it('shows the other phones at the table what was sent, and nobody else anything', async () => {
    const layla = await phone()
    const omar = await phone()
    await send(layla, [pizza({ note: 'For me' })], { name: 'Layla' })
    await waiterOpens('T1')
    const order = await orderOf('T1')
    await company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.steak, qty: 300_000, note: 'Staff note' }], send: true },
    })
    await send(omar, [latte()], { name: 'Omar' })

    const seen = await state(omar)
    expect(seen.order?.lines.map((l) => [l.name, l.by, l.mine, l.note])).toEqual([
      ['Margherita', 'Layla', false, null],
      ['Steak by weight', null, false, null],
      ['Latte', 'Omar', true, null],
    ])
    // One order, however many phones.
    expect(await board()).toHaveLength(1)

    const elsewhere = await phone('T2')
    expect((await state(elsewhere)).order).toBeNull()
  })

  it('cannot order while the floor has paused table orders, and can still call for the bill', async () => {
    const guest = await phone()
    await send(guest, [latte()])
    await company.owner.call(api.pauseGuests, { body: { place: 'table', paused: true } })
    expect(await state(guest)).toMatchObject({ blocked: 'paused' })
    await expect(send(guest, [latte()])).rejects.toMatchObject({ code: 'ordering_paused' })
    await guest.call(api.call, { body: { kind: 'bill_cash' } })
    expect(await company.owner.call(api.desk)).toMatchObject({ tables: 'paused', kiosk: null })
    await company.owner.call(api.pauseGuests, { body: { place: 'table', paused: false } })
    await send(guest, [latte()])
  })

  it('is never offered a sunbed or a pass, which are sold by booking a place', async () => {
    await t.as(company, (ctx) =>
      ctx.tx
        .insertInto('segments.spot')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: company.branchId,
          name: 'S1',
          kind: 'sunbed',
          col: 1,
          row: 1,
          menuItemId: menu.items.latte,
        })
        .execute(),
    )
    const guest = await phone()
    const offered = await guest.call(api.menu)
    expect(offered.items.map((i) => i.id)).not.toContain(menu.items.latte)
    await expect(send(guest, [latte()])).rejects.toMatchObject({ code: 'not_sold_here' })
  })

  it('is never offered an item whose price staff type in, such as an entry fee', async () => {
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('catalog.item')
        .set({ soldBy: 'open', priceFils: 0 })
        .where('id', '=', menu.items.latte)
        .execute(),
    )
    const guest = await phone()

    const offered = await guest.call(api.menu)
    expect(offered.items.map((i) => i.id)).not.toContain(menu.items.latte)
    expect(offered.sections.flatMap((s) => s.itemIds)).not.toContain(menu.items.latte)
    // Sold by weight stays on the menu, to be agreed with a person.
    expect(offered.items.find((i) => i.id === menu.items.steak)?.askStaff).toBe('by_weight')
    await expect(send(guest, [latte()])).rejects.toMatchObject({ code: 'not_sold_here' })
  })

  it('never tells a guest what is not theirs to know', async () => {
    const waiter = await t.person(company, 'waiter', { name: 'Sara Waiter' })
    await waiter.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1], phone: '0501234567', customerName: 'Mr Private' },
    })
    const order = await orderOf('T1')
    await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        lines: [
          {
            menuItemId: menu.items.latte,
            qty: 1_000,
            options: [{ optionId: menu.options['Full fat'] ?? '' }],
          },
        ],
        send: true,
      },
    })
    const guest = await phone()
    await send(guest)
    const everything = JSON.stringify([await state(guest), await guest.call(api.menu)])
    for (const secret of [
      'Sara',
      'Private',
      '501234567',
      'prepArea',
      'vatCategory',
      'cost',
      'remaining',
      order.id,
    ]) {
      expect(everything).not.toContain(secret)
    }
    // A guest's session opens nothing of the staff's.
    await expect(guest.call(orderingApi.order, { params: { id: order.id } })).rejects.toMatchObject({
      status: 401,
    })
    await expect(guest.call(api.desk)).rejects.toMatchObject({ status: 401 })
  })

  it('marks the order as the guest’s on a table the waiter opened but took nothing for', async () => {
    await waiterOpens('T1')
    await send(await phone())
    expect(await orderOf('T1')).toMatchObject({ channel: 'table_qr', tableNames: ['T1'] })

    const taken = await waiterOpens('T2')
    await company.owner.call(orderingApi.addLines, {
      params: { id: taken.id },
      body: {
        lines: [
          {
            menuItemId: menu.items.latte,
            qty: 1_000,
            options: [{ optionId: menu.options['Full fat'] ?? '' }],
          },
        ],
      },
    })
    await send(await phone('T2'))
    expect((await orderOf('T2')).channel).toBe('waiter')
    const marks = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('ordering.orderLine')
        .select('fromGuest')
        .where('orderId', '=', taken.id)
        .orderBy('position')
        .execute(),
    )
    expect(marks.map((m) => m.fromGuest)).toEqual([false, true])
  })

  it('makes one order when two phones send at the same moment', async () => {
    const [a, b] = [await phone(), await phone()]
    await Promise.all([send(a), send(b)])
    expect(await board()).toHaveLength(1)
    expect((await orderOf('T1')).lines).toHaveLength(2)
  })

  it('counts a repeated request once', async () => {
    const guest = await phone()
    const request = { body: { lines: [latte()] }, idempotencyKey: 'tap-1' }
    await guest.call(api.send, request)
    await guest.call(api.send, request)
    expect((await orderOf('T1')).lines).toHaveLength(1)
  })

  it('waits for staff only where an ID has to be seen, and says when they refuse', async () => {
    const guest = await phone()
    const sent = await send(guest, [latte(), dish('mojito')])
    expect(sent.waiting).toBe(true)
    const order = await orderOf('T1')
    expect(order.lines.map((l) => l.state)).toEqual(['sent', 'pending'])
    expect((await state(guest)).order?.lines.map((l) => l.status)).toEqual(['received', 'waiting'])
    await company.owner.call(orderingApi.acceptGuestLines, {
      params: { id: order.id },
      body: { accept: false },
    })
    expect((await state(guest)).order?.lines.map((l) => l.status)).toEqual(['received', 'refused'])
  })

  it('holds everything when the branch asks for that', async () => {
    const rules = await company.owner.call(orderingApi.settings)
    await company.owner.call(orderingApi.saveSettings, { body: { ...rules, acceptGuestOrders: true } })
    expect((await send(await phone())).waiting).toBe(true)
  })

  it('does not offer what the branch may not serve', async () => {
    company = await t.company()
    menu = await seedMenu(t, company)
    tables = await seedTables(t, company)
    const guest = await phone()
    const shown = await guest.call(api.menu)
    expect(shown.items.find((i) => i.id === menu.items.mojito)?.askStaff).toBe('not_now')
    await expect(send(guest, [dish('mojito')])).rejects.toMatchObject({ code: 'not_served_now' })
    const set = dish('lunch', {
      choices: [
        {
          stepId: menu.steps.main,
          menuItemId: menu.items.margherita,
          options: [{ optionId: menu.options.Regular ?? '' }],
        },
        { stepId: menu.steps.drink, menuItemId: menu.items.mojito },
      ],
    })
    await expect(send(guest, [set])).rejects.toMatchObject({ code: 'not_served_now' })
    await expect(send(guest, [dish('steak')])).rejects.toMatchObject({ code: 'ask_staff' })
  })

  it('refuses when the price the guest saw is not the price, and what is sold out', async () => {
    const guest = await phone()
    await expect(send(guest, [latte()], { expectedFils: 1_000 })).rejects.toMatchObject({
      code: 'price_changed',
    })
    expect(await board()).toEqual([])
    await send(guest, [latte()], { expectedFils: 2_000 })
    await company.owner.call(catalogApi.setAvailability, {
      body: { itemId: menu.items.latte, action: 'sold_out', for: 'today' },
    })
    await expect(send(guest)).rejects.toMatchObject({ code: 'sold_out' })
    expect((await guest.call(api.menu)).items.find((i) => i.id === menu.items.latte)?.soldOut).toBe(true)
  })

  it('asks about an allergy the waiter was told, and prints it for the kitchen', async () => {
    const order = await waiterOpens('T1')
    await company.owner.call(orderingApi.updateOrder, {
      params: { id: order.id },
      body: { allergies: ['milk'] },
    })
    const guest = await phone()
    await expect(send(guest)).rejects.toMatchObject({ code: 'allergy' })
    await send(guest, [latte({ confirmAllergy: true })])
    expect((await orderOf('T1')).lines[0]?.allergyConflicts).toEqual(['milk'])
  })
})

describe("the restaurant's look", () => {
  it('reaches the table page, the shop and the receipt, with its colour as the owner chose it', async () => {
    const me = await company.owner.call(identityApi.me)
    const logo = crypto.randomUUID()
    const cover = crypto.randomUUID()
    await company.owner.call(identityApi.saveBrand, {
      params: { id: me.brands[0]?.id ?? '' },
      body: { name: 'Palm', logoFileId: logo, color: '#f97316' },
    })
    await company.owner.call(api.saveShop, {
      body: { enabled: true, coverFileId: cover },
      branchId: company.branchId,
    })
    const code = await tableCode(company.owner, tables.T1)
    const visit = await t.anonymous().call(api.scan, { body: { code } })
    expect(visit.brand).toEqual({ logoFileId: logo, color: '#f97316' })
    const info = await t.anonymous().call(api.shopInfo, { params: { branchId: company.branchId } })
    expect(info).toMatchObject({ brand: { color: '#f97316' }, coverFileId: cover })
  })
})

describe('one rating per visit', () => {
  const paidOnPhone = async () => {
    await useTestGateway(company)
    await settings({ defaultMode: 'pay' })
    const guest = await phone()
    await send(guest)
    const started = await guest.call(api.pay, { body: { pay: { what: 'all' }, tipFils: 0, language: 'en' } })
    await payOnline(t, started.payUrl)
    await t.drainEvents()
    const paid = await guest.call(api.payment, { params: { id: started.paymentId } })
    return { guest, token: paid.receiptToken ?? '' }
  }
  const onReceipt = (token: string) =>
    t.anonymous().call(api.rateReceipt, { params: { token }, body: { rating: 4 } })
  const onReceiptAsks = async (token: string) =>
    (await t.anonymous().call(api.receipt, { params: { token } })).canRate
  const all = async () => (await company.owner.call(guestsApi.feedback, { query: { show: 'all' } })).items

  it('rated at the table is not asked again on the receipt', async () => {
    const { guest, token } = await paidOnPhone()
    await guest.call(api.rate, { body: { rating: 5 } })
    expect(await onReceiptAsks(token)).toBe(false)
    await expect(onReceipt(token)).rejects.toMatchObject({ code: 'already_rated' })
    expect(await all()).toHaveLength(1)
  })

  it('rated on the receipt is not asked again at the table', async () => {
    const { guest, token } = await paidOnPhone()
    await onReceipt(token)
    expect((await state(guest)).canRate).toBe(false)
    await expect(guest.call(api.rate, { body: { rating: 5 } })).rejects.toMatchObject({
      code: 'already_rated',
    })
    expect(await all()).toHaveLength(1)
  })
})

describe('a company with more than one brand', () => {
  /** The first brand stays, and everything on the menu belongs to a second one. */
  const secondBrandSells = async () => {
    const id = crypto.randomUUID()
    await company.owner.call(identityApi.saveBrand, {
      params: { id },
      body: { name: 'Night Wings', color: '#111111' },
    })
    await t.as(company, async (ctx) => {
      await ctx.tx.updateTable('catalog.menu').set({ brandId: id }).execute()
      await ctx.tx.updateTable('catalog.item').set({ brandId: id }).execute()
    })
  }

  it('shows guests the brand whose food they are ordering (C8)', async () => {
    await secondBrandSells()
    await company.owner.call(api.saveShop, { body: { enabled: true } })
    const code = await tableCode(company.owner, tables.T1)
    const visit = await t.anonymous().call(api.scan, { body: { code } })
    expect(visit).toMatchObject({ name: 'Night Wings', brand: { color: '#111111' } })
    const info = await t.anonymous().call(api.shopInfo, { params: { branchId: company.branchId } })
    expect(info).toMatchObject({ name: 'Night Wings', brand: { color: '#111111' } })
  })

  it('and on the receipt the brand of what was bought', async () => {
    await secondBrandSells()
    await useTestGateway(company)
    await settings({ defaultMode: 'pay' })
    const guest = await phone()
    await send(guest)
    const started = await guest.call(api.pay, { body: { pay: { what: 'all' }, tipFils: 0, language: 'en' } })
    await payOnline(t, started.payUrl)
    await t.drainEvents()
    const paid = await guest.call(api.payment, { params: { id: started.paymentId } })
    const receipt = await t.anonymous().call(api.receipt, { params: { token: paid.receiptToken ?? '' } })
    expect(receipt.brand).toMatchObject({ color: '#111111' })
  })
})

describe('a photographed code', () => {
  it('orders nothing until staff have opened the table, when the owner asks for that', async () => {
    await settings({ tableCheck: 'staff_opens' })
    const guest = await phone()
    expect((await state(guest)).blocked).toBe('staff_opens')
    await expect(send(guest)).rejects.toMatchObject({ code: 'table_not_open' })
    await guest.call(api.call, { body: { kind: 'waiter' } })
    await waiterOpens('T1')
    expect((await state(guest)).blocked).toBeNull()
    await send(guest)
  })

  it('needs today’s code, when the owner asks for that, and guessing locks', async () => {
    await settings({ tableCheck: 'daily_code' })
    const { todayCode } = await company.owner.call(api.getSettings)
    await waiterOpens('T1')
    const order = await orderOf('T1')
    await company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        lines: [
          {
            menuItemId: menu.items.latte,
            qty: 1_000,
            options: [{ optionId: menu.options['Full fat'] ?? '' }],
          },
        ],
        send: true,
      },
    })

    const guest = await phone()
    // Nor does it see what the table is having.
    expect(await state(guest)).toMatchObject({ blocked: 'daily_code', order: null })
    await expect(send(guest)).rejects.toMatchObject({ code: 'table_code_needed' })
    await expect(guest.call(api.call, { body: { kind: 'bill' } })).rejects.toMatchObject({
      code: 'table_code_needed',
    })
    const wrong = todayCode === '0000' ? '0001' : '0000'
    expect(await guest.call(api.tableCode, { body: { code: wrong } })).toEqual({ ok: false })
    expect(await guest.call(api.tableCode, { body: { code: todayCode } })).toEqual({ ok: true })
    expect((await state(guest)).order?.lines).toHaveLength(1)
    await send(guest)

    const guesser = await phone()
    for (let i = 0; i < 5; i++) await guesser.call(api.tableCode, { body: { code: wrong } })
    await expect(guesser.call(api.tableCode, { body: { code: todayCode } })).rejects.toMatchObject({
      code: 'code_locked',
    })
  })

  it('tells staff when a phone orders at a table nobody had opened', async () => {
    await send(await phone())
    const alerts = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('platform.notification').select('kind').execute(),
    )
    expect(alerts.map((a) => a.kind)).toContain('ordering.guest_seated')
  })

  it('stops working once the card is replaced', async () => {
    const old = await tableCode(company.owner, tables.T1)
    await company.owner.call(floorApi.replaceCode, { params: { id: tables.T1 } })
    await expect(scanCode(t, old)).rejects.toMatchObject({ status: 404 })
    await expect(scanCode(t, 'made-up')).rejects.toMatchObject({ status: 404 })
  })
})

describe('the visit ends', () => {
  it('and what is given back afterwards shows on the order page and the receipt', async () => {
    const guest = await phone()
    await send(guest)
    await payAll('T1')
    await t.drainEvents()
    const [receipt] = (await state(guest)).receipts
    expect(receipt).toMatchObject({ refundedFils: 0 })
    const token = receipt?.token ?? ''
    const invoiceId = await t.as(company, async (ctx) =>
      ctx.tx.selectFrom('tax.invoice').select('id').orderBy('issuedAt', 'desc').executeTakeFirstOrThrow(),
    )
    await company.owner.call(paymentsApi.creditInvoice, {
      params: { id: invoiceId.id },
      body: { refundId: crypto.randomUUID(), reason: 'Cold coffee', lines: null },
    })
    await t.drainEvents()
    expect((await state(guest)).receipts[0]).toMatchObject({ refundedFils: receipt?.totalFils })
    const paper = await t.anonymous().call(api.receipt, { params: { token } })
    expect(paper.refunds).toMatchObject([{ totalFils: receipt?.totalFils }])
  })

  it('when the bill is paid: the old page orders nothing, a new scan starts fresh', async () => {
    const orderer = await phone()
    const onlooker = await phone()
    await send(orderer)
    await payAll('T1')

    const after = await state(orderer)
    expect(after.visit).toBe('over')
    expect(after.receipts).toHaveLength(1)
    expect((await state(onlooker)).visit).toBe('over')
    for (const old of [orderer, onlooker]) {
      await expect(send(old)).rejects.toMatchObject({ code: 'visit_over' })
      await expect(old.call(api.call, { body: { kind: 'waiter' } })).rejects.toMatchObject({
        code: 'visit_over',
      })
    }
    expect(await board()).toEqual([])

    t.clock.advance({ minutes: 5 })
    const next = await phone()
    expect(await state(next)).toMatchObject({ visit: 'open', order: null, receipts: [] })
    await send(next)
    // The old phone still sees nothing of the next party.
    expect((await state(onlooker)).order).toBeNull()
  })

  it('after a few hours in any case', async () => {
    const guest = await phone()
    t.clock.advance({ hours: 4, minutes: 1 })
    await expect(send(guest)).rejects.toMatchObject({ status: 401 })
  })

  it('does not let one phone flood the kitchen', async () => {
    const guest = await phone()
    for (let i = 0; i < 6; i++) await send(guest)
    await expect(send(guest)).rejects.toMatchObject({ code: 'too_many_orders' })
    t.clock.advance({ minutes: 11 })
    await send(guest)
  })

  it('lets an area look but not order', async () => {
    const areas = await company.owner.call(floorApi.listTables)
    const area = areas.find((a) => a.id === tables.T1)?.areaId ?? ''
    await settings({ areaModes: { [area]: 'look' } })
    const guest = await phone()
    expect((await state(guest)).mode).toBe('look')
    await expect(send(guest)).rejects.toMatchObject({ code: 'look_only' })
    await send(await phone('B1'))
  })
})

describe('an area where guests only pay', () => {
  beforeEach(async () => {
    await useTestGateway(company)
    await settings({ defaultMode: 'pay_only' })
  })

  it('refuses orders from the phone, whatever the request says', async () => {
    await expect(send(await phone())).rejects.toMatchObject({ code: 'look_only' })
    expect(await board()).toHaveLength(0)
  })

  it('shows what the waiter took and takes the money for it', async () => {
    const guest = await phone()
    await waiterOpens('T1')
    const order = await orderOf('T1')
    await company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: {
        lines: [
          {
            menuItemId: menu.items.latte,
            qty: 1_000,
            options: [{ optionId: menu.options['Full fat'] ?? '' }],
          },
        ],
        send: true,
      },
    })
    const seen = await state(guest)
    expect(seen).toMatchObject({ mode: 'pay_only', canPayOnline: true })
    expect(seen.order?.totals.totalFils).toBeGreaterThan(0)
    const started = await guest.call(api.pay, { body: { pay: { what: 'all' }, tipFils: 0, language: 'en' } })
    await payOnline(t, started.payUrl)
    await t.drainEvents()
    expect((await state(guest)).visit).toBe('over')
    expect(await board()).toHaveLength(0)
  })
})

describe('the receipt on the phone', () => {
  const paidReceipt = async () => {
    await useTestGateway(company)
    await settings({ defaultMode: 'pay' })
    const guest = await phone()
    await send(guest)
    const started = await guest.call(api.pay, { body: { pay: { what: 'all' }, tipFils: 0, language: 'en' } })
    await payOnline(t, started.payUrl)
    await t.drainEvents()
    const paid = await guest.call(api.payment, { params: { id: started.paymentId } })
    return paid.receiptToken ?? ''
  }
  const sendTo = (token: string, number: string) =>
    t.anonymous().call(api.sendReceipt, { params: { token }, body: { phone: number, language: 'en' } })
  it('asks once how it was, and a poor answer tells the manager at once', async () => {
    const token = await paidReceipt()
    const answer = (rating: number) =>
      t.anonymous().call(api.rateReceipt, { params: { token }, body: { rating, comment: 'Cold food' } })
    expect((await t.anonymous().call(api.receipt, { params: { token } })).canRate).toBe(true)
    await answer(2)
    expect((await t.anonymous().call(api.receipt, { params: { token } })).canRate).toBe(false)
    await expect(answer(5)).rejects.toMatchObject({ code: 'already_rated' })
    const feedback = await company.owner.call(guestsApi.feedback, { query: { show: 'open' } })
    expect(feedback.items).toMatchObject([{ rating: 2, comment: 'Cold food', source: 'receipt' }])
    const { items } = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(items.map((n) => n.kind)).toContain('guests.bad_feedback')
  })

  it('refuses land lines and stops after a few sends', async () => {
    const token = await paidReceipt()
    await expect(sendTo(token, '04 333 4444')).rejects.toMatchObject({ code: 'mobile_needed' })
    await sendTo(token, '0505111001')
    await sendTo(token, '0505111002')
    await sendTo(token, '0505111003')
    await expect(sendTo(token, '0505111004')).rejects.toMatchObject({ code: 'receipt_too_often' })
    await expect(sendTo(`${token}x`, '0505111005')).rejects.toMatchObject({ status: 404 })
  })
})

describe('the question on the phone', () => {
  it('comes once the bill is paid, not before, and only once', async () => {
    const guest = await phone()
    await send(guest)
    expect((await state(guest)).canRate).toBe(false)
    await expect(guest.call(api.rate, { body: { rating: 5 } })).rejects.toMatchObject({
      code: 'not_rated_yet',
    })
    await payAll('T1')
    expect((await state(guest)).canRate).toBe(true)
    await guest.call(api.rate, { body: { rating: 5 } })
    expect((await state(guest)).canRate).toBe(false)
    await expect(guest.call(api.rate, { body: { rating: 1 } })).rejects.toMatchObject({
      code: 'already_rated',
    })
    const feedback = await company.owner.call(guestsApi.feedback, { query: { show: 'all' } })
    expect(feedback.items).toMatchObject([{ rating: 5, source: 'table_order' }])
  })
})

describe('calling staff', () => {
  it('is one call until somebody went, and the bill is marked on the table', async () => {
    const guest = await phone()
    await send(guest)
    await guest.call(api.call, { body: { kind: 'waiter' } })
    await guest.call(api.call, { body: { kind: 'waiter' } })
    await guest.call(api.call, { body: { kind: 'bill_card' } })
    const { calls } = await company.owner.call(api.desk)
    expect(calls.map((c) => [c.kind, c.tableName])).toEqual([
      ['waiter', 'T1'],
      ['bill_card', 'T1'],
    ])
    expect((await board())[0]?.state).toBe('bill_asked')
    await company.owner.call(api.answerCall, { params: { id: calls[0]?.id ?? '' } })
    expect((await company.owner.call(api.desk)).calls).toHaveLength(1)

    const other = await t.company()
    await expect(
      other.owner.call(api.answerCall, { params: { id: calls[1]?.id ?? '' } }),
    ).rejects.toMatchObject({
      status: 404,
    })
    const kitchen = await t.person(company, 'kitchen')
    await expect(kitchen.call(api.desk)).rejects.toMatchObject({ status: 403 })
    await expect(kitchen.call(api.saveSettings, { body: {} })).rejects.toMatchObject({ status: 403 })
  })
})

describe('paying from the phone', () => {
  beforeEach(async () => {
    await useTestGateway(company)
    await settings({ defaultMode: 'pay' })
  })
  const pay = (
    who: Awaited<ReturnType<typeof phone>>,
    wanted: Parameters<typeof who.call<typeof api.pay>>[1],
  ) => who.call(api.pay, wanted)
  const body = (what: object, tipFils = 0) => ({
    body: { pay: what as { what: 'all' }, tipFils, language: 'en' as const },
  })

  it('pays my dishes, then a share, then the rest, and gives receipts by link', async () => {
    const layla = await phone()
    const omar = await phone()
    await send(layla, [pizza()])
    await send(omar, [latte()])
    const seen = await state(layla)
    expect(seen.canPayOnline).toBe(true)
    const mine = seen.order?.lines.filter((l) => l.mine).map((l) => l.id) ?? []

    const first = await pay(layla, body({ what: 'items', lineIds: mine }, 500))
    await expect(omar.call(api.payment, { params: { id: first.paymentId } })).rejects.toMatchObject({
      status: 404,
    })
    expect(await layla.call(api.payment, { params: { id: first.paymentId } })).toMatchObject({
      state: 'waiting',
      amountFils: 4_500,
      tipFils: 500,
    })
    // While she pays, nobody else can pay the same money.
    await expect(pay(omar, body({ what: 'all' }))).rejects.toMatchObject({ code: 'payment_in_progress' })
    await payOnline(t, first.payUrl)
    expect((await layla.call(api.payment, { params: { id: first.paymentId } })).state).toBe('paid')
    expect((await state(omar)).order).toMatchObject({ paidFils: 4_500, openFils: 2_000 })

    const share = await pay(omar, body({ what: 'share', ways: 2 }))
    await payOnline(t, share.payUrl)
    const rest = await pay(omar, body({ what: 'all' }))
    await payOnline(t, rest.payUrl)
    const done = await omar.call(api.payment, { params: { id: rest.paymentId } })
    expect(done).toMatchObject({ state: 'paid', amountFils: 1_000 })

    const token = done.receiptToken ?? ''
    const receipt = await t.anonymous().call(api.receipt, { params: { token } })
    expect(receipt.totals.totalFils).toBe(6_500)
    const forged = `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`
    await expect(t.anonymous().call(api.receipt, { params: { token: forged } })).rejects.toMatchObject({
      status: 404,
    })
    expect((await state(layla)).visit).toBe('over')
    await t.drainEvents()
  })

  it('is refused where the area only orders', async () => {
    await settings({ defaultMode: 'order' })
    const guest = await phone()
    await send(guest)
    await expect(pay(guest, body({ what: 'all' }))).rejects.toMatchObject({ code: 'pay_with_staff' })
  })
})

describe('what bookings ahead are worth', () => {
  it('starts from what a guest at a table has spent, and says nothing without that', async () => {
    const spend = () => company.owner.call(orderingApi.spendPerGuest)
    expect(await spend()).toEqual({ fils: null })
    const order = await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1], covers: 2 },
    })
    await company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [pizza()], send: true },
    })
    await payAll('T1')
    // One pizza of 45.00 between two.
    expect(await spend()).toEqual({ fils: 2_250 })
  })
})

describe('a known guest', () => {
  const prove = async (who: Awaited<ReturnType<typeof phone>>, number = '050 123 4567') => {
    const { testCode = '' } = await who.call(api.phoneCode, { body: { phone: number, language: 'en' } })
    return who.call(api.phoneVerify, { body: { code: testCode, name: 'Layla Hassan', language: 'en' } })
  }

  it('brings allergies once the phone is proven', async () => {
    const { id } = await company.owner.call(guestsApi.create, {
      body: { name: 'Layla Hassan', phones: ['0501234567'], language: 'en', tags: [], avoids: ['onion'] },
    })
    await company.owner.call(guestsApi.setAllergies, {
      params: { id },
      body: { consent: true, allergies: [{ allergen: 'milk' }] },
    })
    const guest = await phone()
    const { testCode = '' } = await guest.call(api.phoneCode, {
      body: { phone: '0501234567', language: 'en' },
    })
    const wrong = testCode === '000000' ? '000001' : '000000'
    const verify = (code: string) =>
      guest.call(api.phoneVerify, { body: { code, name: 'Anyone', language: 'en' } })
    expect(await verify(wrong)).toEqual({ known: null })
    expect((await verify(testCode)).known).toEqual({
      name: 'Layla Hassan',
      allergies: ['milk'],
      avoids: ['onion'],
    })

    await expect(send(guest, [pizza()])).rejects.toMatchObject({ code: 'allergy' })
    await send(guest, [pizza({ confirmAllergy: true })])
    const line = (await orderOf('T1')).lines[0]
    expect(line).toMatchObject({ allergyConflicts: ['milk'] })
    // What they avoid is taken out for them.
    expect(line?.options.map((o) => o.name)).toContain('No onion')
  })

  it('sees their points once the phone is proven, where the venue gives any', async () => {
    const { id } = await company.owner.call(guestsApi.create, {
      body: { name: 'Layla Hassan', phones: ['0501234567'], language: 'en', tags: [], avoids: [] },
    })
    const guest = await phone()
    await prove(guest)
    expect((await state(guest)).known?.card).toBeNull()
    await company.owner.call(guestsApi.saveReward, {
      params: { id: crypto.randomUUID() },
      body: { name: 'Dessert', paysWith: 'points', cost: 100, gives: 'amount', amountFils: 2_000 },
    })
    await company.owner.call(guestsApi.adjustLoyalty, {
      params: { id },
      body: { amount: 40, reason: 'Opening' },
    })
    expect((await state(guest)).known?.card).toMatchObject({ points: 40 })
  })

  it('cannot be guessed, and nobody can be flooded with messages', async () => {
    const guest = await phone()
    const { testCode = '' } = await guest.call(api.phoneCode, {
      body: { phone: '0502222222', language: 'en' },
    })
    const wrong = testCode === '000000' ? '000001' : '000000'
    for (let i = 0; i < 5; i++) {
      await guest.call(api.phoneVerify, { body: { code: wrong, name: 'Someone', language: 'en' } })
    }
    const late = await guest.call(api.phoneVerify, {
      body: { code: testCode, name: 'Someone', language: 'en' },
    })
    expect(late).toEqual({ known: null })
    await prove(await phone('T2'), '0502222222')
    await prove(await phone('T3'), '0502222222')
    await expect(prove(await phone('T4'), '0502222222')).rejects.toMatchObject({ code: 'code_too_often' })
  })
})

describe('a known guest and their usual', () => {
  const recognise = async (who: Awaited<ReturnType<typeof phone>>) => {
    const sent = await who.call(api.phoneCode, { body: { phone: '0505123456', language: 'en' } })
    await who.call(api.phoneVerify, { body: { code: sent.testCode ?? '', name: 'Layla', language: 'en' } })
  }

  it('is what their own phone ordered, not what the whole table had', async () => {
    const first = await phone()
    await recognise(first)
    expect((await state(first)).known).toMatchObject({ usual: null, liked: [] })
    await send(first, [latte({ qty: 2_000 })])
    const friend = await phone()
    await send(friend, [pizza()])
    await payAll('T1')

    t.clock.advance({ days: 1 })
    const again = await phone('T2')
    await recognise(again)
    const known = (await state(again)).known
    expect(known?.usual).toMatchObject({
      kind: 'last',
      lines: [
        { menuItemId: menu.items.latte, qty: 2_000, options: [{ optionId: menu.options['Full fat'] }] },
      ],
    })
    // Sent again just as it was, and the allergy check is the server's.
    await send(again, known?.usual?.lines ?? [])
    expect((await orderOf('T2')).lines.map((l) => l.name)).toEqual(['Latte'])
  })
})

describe('the limits hold', () => {
  it('counts by the token that signs in, whatever cookie comes with it', async () => {
    const guest = await phone()
    const statuses: number[] = []
    for (let i = 0; i < 14; i++) {
      const response = await t.app.http.inject({
        method: 'POST',
        url: '/api/guest/call',
        headers: { authorization: `Bearer ${guest.token}`, cookie: `mf_guest=made-up-${i}` },
        payload: { kind: 'waiter' },
      })
      statuses.push(response.statusCode)
    }
    expect(statuses.filter((s) => s === 429)).toHaveLength(2)
  })

  it('keeps to a number of messages for the whole branch, and tells the manager once', async () => {
    const ask = async (table: keyof typeof tables, number: string) =>
      (await phone(table)).call(api.phoneCode, { body: { phone: number, language: 'en' } })
    await ask('T1', '0504000001')
    // Ninety-eight more went out from other pages within the hour.
    await t.as(company, (ctx) =>
      sql`update ordering.guest_visit set phone_sent_at = array_fill(${ctx.now.toISOString()}::timestamptz, array[99]),
        phone_sent_to = array_fill('x'::text, array[99])`.execute(ctx.tx),
    )
    await ask('T2', '0504000002')
    await expect(ask('T3', '0504000003')).rejects.toMatchObject({ code: 'code_too_often' })
    await expect(ask('T4', '0504000004')).rejects.toMatchObject({ code: 'code_too_often' })
    const notices = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select('kind')
        .where('kind', '=', 'ordering.guest_codes_limit')
        .execute(),
    )
    expect(new Set(notices.map((n) => n.kind)).size).toBe(1)
    t.clock.advance({ minutes: 61 })
    await ask('T5', '0504000005')
  })

  it('sends a code to a mobile number only, and counts it even when the page changes its number', async () => {
    const guest = await phone()
    const ask = (number: string) => guest.call(api.phoneCode, { body: { phone: number, language: 'en' } })
    await expect(ask('04 333 4444')).rejects.toMatchObject({ code: 'mobile_needed' })
    await expect(ask('600 555555')).rejects.toMatchObject({ status: 422 })
    await expect(ask('800 123456')).rejects.toMatchObject({ status: 422 })
    await ask('0505000001')
    await ask('0505000002')
    const other = await phone('T2')
    const again = () => other.call(api.phoneCode, { body: { phone: '0505000001', language: 'en' } })
    await again()
    await again()
    await expect(
      (await phone('T3')).call(api.phoneCode, { body: { phone: '0505000001', language: 'en' } }),
    ).rejects.toMatchObject({
      code: 'code_too_often',
    })
  })
})

describe('the online shop', () => {
  const shop: ShopSettings = {
    enabled: true,
    rounds: false,
    pickup: true,
    delivery: true,
    zones: [
      {
        name: 'Marina',
        nameAr: 'المارينا',
        feeFils: 1_000,
        minOrderFils: 5_000,
        extraMinutes: 0,
        radiusKm: null,
        outline: null,
      },
    ],
    leadMinutes: 40,
    openFrom: null,
    openTo: null,
    acceptFirst: false,
    unprovenPerHour: 20,
    onlinePayment: false,
    maxOrderFils: 20_000,
    coverFileId: null,
    location: null,
    payFirstPickup: false,
    payFirstDelivery: false,
    busyExtraMinutes: 20,
    busyPerQuarter: 2,
  }
  const save = (change: Partial<ShopSettings> = {}) =>
    company.owner.call(api.saveShop, { body: { ...shop, ...change } })
  const pickup = { kind: 'pickup' as const, name: 'Noor', phone: '0503333333', at: null }
  const delivery = {
    kind: 'delivery' as const,
    name: 'Noor',
    phone: '0503333333',
    zone: 'Marina',
    address: 'Tower 3, flat 1204',
    at: null,
  }
  const visitor = () => shopVisitor(t, company.branchId)
  const webOrders = async () => {
    const all = await board()
    return Promise.all(all.map((o) => company.owner.call(orderingApi.order, { params: { id: o.id } })))
  }

  describe('when it must be paid first', () => {
    // The day's jobs of every restaurant made so far in this file: work of its own, not of the first test that waits.
    beforeAll(() => t.app.worker.runDueSchedules())
    beforeEach(async () => {
      await useTestGateway(company)
      await save({ payFirstPickup: true })
    })

    const tickets = async () => (await company.owner.call(orderingApi.kitchen, { query: {} })).tickets
    const order = async (who: Awaited<ReturnType<typeof visitor>>) => {
      const sent = await send(who, [latte()], { fulfilment: pickup })
      expect(sent.payBy).not.toBeNull()
      return sent
    }
    const payFor = (who: Awaited<ReturnType<typeof visitor>>) =>
      who.call(api.pay, { body: { pay: { what: 'all' }, tipFils: 0, language: 'en' } })
    const expire = async () => {
      t.clock.advance({ minutes: 21 })
      await t.app.worker.runDueSchedules()
    }

    it('needs a payment company', async () => {
      const other = await t.company()
      await expect(
        other.owner.call(api.saveShop, { body: { ...shop, payFirstPickup: true } }),
      ).rejects.toMatchObject({ code: 'online_payments_off' })
    })

    it('keeps the kitchen empty until the money is there, and then sends it', async () => {
      const guest = await visitor()
      await order(guest)
      expect(await tickets()).toEqual([])
      const seen = await state(guest)
      expect(seen).toMatchObject({ canPayOnline: true, notPaid: false })
      expect(seen.payBy).not.toBeNull()
      const [placed] = await board()
      expect(placed?.payBy).not.toBeNull()
      // No other door into the kitchen.
      await expect(
        company.owner.call(orderingApi.send, { params: { id: placed?.id ?? '' }, body: {} }),
      ).rejects.toMatchObject({ code: 'waiting_for_payment' })
      await expect(
        guest.call(api.pay, { body: { pay: { what: 'share', ways: 2 }, tipFils: 0, language: 'en' } }),
      ).rejects.toMatchObject({ code: 'pay_all_first' })

      await payOnline(t, (await payFor(guest)).payUrl)
      await t.drainEvents()
      expect((await tickets()).map((x) => x.state)).toEqual(['new'])
      expect((await state(guest)).payBy).toBeNull()
    })

    it('turns new numbers away once very many orders wait for their money', async () => {
      const answers: string[] = []
      for (let i = 0; i < 42; i++) {
        // From many addresses, as somebody who means it would.
        const started = await t.app.http.inject({
          method: 'POST',
          url: `/api/guest/shop/${company.branchId}/start`,
          remoteAddress: `10.2.${i}.1`,
        })
        const guest = new Client(t.app, {
          token: started.cookies.find((c) => c.name === 'mf_guest')?.value ?? '',
        })
        answers.push(
          await send(guest, [latte()], { fulfilment: { ...pickup, phone: `05044000${10 + i}` } })
            .then(() => 'ok')
            .catch((e: { code: string }) => e.code),
        )
      }
      expect(answers.filter((a) => a === 'ok')).toHaveLength(40)
      expect(answers.at(-1)).toBe('shop_busy')
    })

    it('neither holds new numbers for staff nor counts them, as the money is the proof', async () => {
      await save({ payFirstPickup: true, unprovenPerHour: 1 })
      const from = async (number: string) =>
        send(await visitor(), [latte()], { fulfilment: { ...pickup, phone: number } })
      for (const number of ['0503333341', '0503333342', '0503333343']) {
        const sent = await from(number)
        expect(sent).toMatchObject({ waiting: false })
        expect(sent.payBy).not.toBeNull()
      }
      // Without paying first the allowance is still whole, and only then used up.
      await save({ unprovenPerHour: 1 })
      expect(await from('0503333344')).toMatchObject({ waiting: false, payBy: null })
      expect(await from('0503333345')).toMatchObject({ waiting: true, payBy: null })
    })

    it('gives up an unpaid order, returns its portions and never shows it to the kitchen', async () => {
      await company.owner.call(catalogApi.setAvailability, {
        body: { itemId: menu.items.latte, action: 'count', remaining: 1 },
      })
      const guest = await visitor()
      await order(guest)
      await expire()
      expect(await tickets()).toEqual([])
      expect(await board()).toEqual([])
      expect(await state(guest)).toMatchObject({ notPaid: true, payBy: null, order: null })
      await expect(payFor(guest)).rejects.toMatchObject({ code: 'not_paid_in_time' })
      // The portion can be ordered again.
      await order(await visitor())
    })

    it('takes the money of a guest who paid at the last moment, and makes the food', async () => {
      const guest = await visitor()
      await order(guest)
      const { payUrl } = await payFor(guest)
      // Paid on the gateway's page, but the message about it never came.
      await t.as(company, (ctx) =>
        ctx.tx
          .updateTable('payments.testSession')
          .set({ state: 'paid' })
          .where('id', '=', payUrl.split('/').pop() ?? '')
          .execute(),
      )
      await expire()
      await t.drainEvents()
      expect((await tickets()).map((x) => x.state)).toEqual(['new'])
      // Paid in full, so it is closed and done with.
      expect((await state(guest)).payBy).toBeNull()
      expect((await state(guest)).order?.openFils).toBe(0)
    })

    it('writes down money that arrives after the order was given up, and sends it back', async () => {
      const guest = await visitor()
      await order(guest)
      const { paymentId } = await payFor(guest)
      await expire()
      // The payment company took it after all.
      await t.as(company, (ctx) =>
        ctx.tx
          .updateTable('payments.testSession')
          .set({ state: 'paid' })
          .where('id', '=', paymentId)
          .execute(),
      )
      const payment = await guest.call(api.payment, { params: { id: paymentId } })
      expect(payment.state).not.toBe('paid')
      const late = await t.as(company, async (ctx) => {
        const { applyNews } = await import('../payments/application/online.ts')
        const attempt = await ctx.tx
          .selectFrom('payments.attempt')
          .select(['amountFils', 'branchId'])
          .where('id', '=', paymentId)
          .executeTakeFirstOrThrow()
        await applyNews(ctx, paymentId, { state: 'paid', amountFils: attempt.amountFils })
        return ctx.tx
          .selectFrom('payments.attempt as a')
          .innerJoin('payments.payment as p', 'p.id', 'a.id')
          .select(['a.state', 'a.problem', 'p.amountFils'])
          .where('a.id', '=', paymentId)
          .executeTakeFirst()
      })
      expect(late).toMatchObject({ state: 'failed', problem: 'given_back' })
      expect(late?.amountFils).toBeGreaterThan(0)
      expect(await tickets()).toEqual([])
    })

    it('cannot be split or taken apart, so that part of the money never starts all of the food', async () => {
      const guest = await visitor()
      await send(guest, [latte(), pizza()], { fulfilment: pickup })
      const [placed] = await board()
      const id = placed?.id ?? ''
      await expect(
        company.owner.call(orderingApi.split, { params: { id }, body: { by: 'even', ways: 4 } }),
      ).rejects.toMatchObject({ code: 'waiting_for_payment' })
      const full = await company.owner.call(orderingApi.order, { params: { id } })
      await expect(
        company.owner.call(orderingApi.moveLines, {
          params: { id },
          body: { lineIds: [full.lines[0]?.id ?? ''], toTableId: tables.T2 },
        }),
      ).rejects.toMatchObject({ code: 'waiting_for_payment' })
      expect(await tickets()).toEqual([])
    })

    it('does not say "not paid in time" when staff cancelled it', async () => {
      const guest = await visitor()
      await order(guest)
      const [placed] = await board()
      await company.owner.call(orderingApi.cancelOrder, {
        params: { id: placed?.id ?? '' },
        body: { reason: 'Sold out', made: false },
      })
      expect((await state(guest)).notPaid).toBe(false)
    })

    it('takes no new payment once the time is up', async () => {
      const guest = await visitor()
      await order(guest)
      t.clock.advance({ minutes: 21 })
      await expect(payFor(guest)).rejects.toMatchObject({ code: 'not_paid_in_time' })
    })

    it('asks how it was once the food has come, not when it was paid ahead', async () => {
      const guest = await visitor()
      await order(guest)
      await payOnline(t, (await payFor(guest)).payUrl)
      await t.drainEvents()
      expect((await state(guest)).canRate).toBe(false)
      await expect(guest.call(api.rate, { body: { rating: 5 } })).rejects.toMatchObject({
        code: 'not_rated_yet',
      })
      t.clock.advance({ minutes: 61 })
      expect((await state(guest)).canRate).toBe(true)
    })

    it('holds a kiosk order until it is paid at the counter', async () => {
      await settings({ kioskPayFirst: true })
      const guest = await kioskVisitor(t, company)
      const sent = await send(guest, [latte()], { name: 'Sami' })
      expect(sent.payBy).not.toBeNull()
      expect(await tickets()).toEqual([])
      const [placed] = await board()
      const full = await company.owner.call(orderingApi.order, { params: { id: placed?.id ?? '' } })
      await t.as(company, (ctx) =>
        applyPayment(ctx, full.checks[0]?.id ?? '', {
          paymentId: crypto.randomUUID(),
          method: 'cash',
          amountFils: full.openFils,
          tipFils: 0,
        }),
      )
      expect((await tickets()).map((x) => x.state)).toEqual(['new'])
    })
  })

  it('slows down when the kitchen is busy: longer times and fewer orders a quarter of an hour', async () => {
    await save()
    await company.owner.call(api.slowShop, { body: { busy: true } })
    const info = await t.anonymous().call(api.shopInfo, { params: { branchId: company.branchId } })
    expect(info).toMatchObject({ busy: true, leadMinutes: 60, closed: null })
    const guest = await visitor()
    // 45 minutes ahead was fine before; a busy kitchen needs an hour.
    await expect(
      send(guest, [latte()], { fulfilment: { ...pickup, at: '2027-01-01T08:45:00Z' } }),
    ).rejects.toMatchObject({ code: 'too_soon' })
    const other = (number: string) => ({ ...pickup, phone: number, at: '2027-01-01T10:02:00Z' })
    await send(guest, [latte()], { fulfilment: other('0503333301') })
    await send(await visitor(), [latte()], { fulfilment: other('0503333302') })
    await expect(send(await visitor(), [latte()], { fulfilment: other('0503333303') })).rejects.toMatchObject(
      { code: 'slot_full', details: { at: '2027-01-01T10:15:00.000Z' } },
    )
    await send(await visitor(), [latte()], {
      fulfilment: { ...pickup, phone: '0503333303', at: '2027-01-01T10:15:00Z' },
    })
    await company.owner.call(api.slowShop, { body: { busy: false } })
    await send(await visitor(), [latte()], { fulfilment: other('0503333304') })
  })

  it('keeps an allergy written in a note only with a separate yes', async () => {
    await save()
    const guest = await visitor()
    const order = (extra: object) => send(guest, [latte()], { fulfilment: pickup, ...extra })
    await expect(order({ note: 'I have a nut allergy' })).rejects.toMatchObject({
      code: 'allergy_consent_needed',
    })
    await order({ note: 'I have a nut allergy', allergyConsent: true })
  })

  it('takes longer to an area that is further away', async () => {
    const zones = [{ ...(shop.zones[0] as ShopSettings['zones'][number]), minOrderFils: 0, extraMinutes: 60 }]
    await save({ zones })
    // 45 minutes ahead: fine to collect, too soon to bring that far.
    const at = '2027-01-01T08:45:00Z'
    await expect(send(await visitor(), [latte()], { fulfilment: { ...delivery, at } })).rejects.toMatchObject(
      {
        code: 'too_soon',
      },
    )
    await send(await visitor(), [latte()], { fulfilment: { ...pickup, phone: '0503333321', at } })
  })

  it('reaches only those inside a circle or a drawn area, by the position their phone gives', async () => {
    const branchAt = { lat: 25.0805, lng: 55.1403 }
    const near = { lat: 25.09, lng: 55.145 }
    const far = { lat: 25.2, lng: 55.27 }
    const zones = [{ ...(shop.zones[0] as ShopSettings['zones'][number]), minOrderFils: 0, radiusKm: 3 }]
    await expect(save({ zones })).rejects.toMatchObject({ code: 'branch_location_needed' })
    await save({ zones, location: branchAt })
    const guest = await visitor()
    const to = (location: typeof near | null) => ({ fulfilment: { ...delivery, location } })
    await expect(send(guest, [latte()], to(null))).rejects.toMatchObject({ code: 'location_needed' })
    await expect(send(guest, [latte()], to(far))).rejects.toMatchObject({ code: 'outside_area' })
    await send(guest, [latte()], to(near))
    // The same with a shape drawn around the far place instead.
    const outline = [
      { lat: 25.19, lng: 55.26 },
      { lat: 25.21, lng: 55.26 },
      { lat: 25.21, lng: 55.28 },
      { lat: 25.19, lng: 55.28 },
    ]
    await save({ zones: [{ ...(zones[0] as ShopSettings['zones'][number]), radiusKm: null, outline }] })
    await expect(send(await visitor(), [latte()], to(near))).rejects.toMatchObject({ code: 'outside_area' })
    await send(await visitor(), [latte()], {
      fulfilment: { ...delivery, phone: '0503333309', location: far },
    })
  })

  it('does not exist until it is switched on, and stops when paused', async () => {
    await expect(visitor()).rejects.toMatchObject({ status: 404 })
    await expect(
      t.anonymous().call(api.shopInfo, { params: { branchId: company.branchId } }),
    ).rejects.toMatchObject({
      status: 404,
    })
    await save()
    const guest = await visitor()
    await company.owner.call(api.pauseShop, { body: { paused: true } })
    expect(await t.anonymous().call(api.shopInfo, { params: { branchId: company.branchId } })).toMatchObject({
      closed: 'paused',
    })
    await expect(send(guest, [latte()], { fulfilment: pickup })).rejects.toMatchObject({
      code: 'shop_closed',
    })
  })

  it('takes a pick-up order without alcohol, and every order is its own', async () => {
    await save()
    const guest = await visitor()
    const ids = (await guest.call(api.menu)).items.map((i) => i.id)
    expect(ids).toContain(menu.items.latte)
    expect(ids).not.toContain(menu.items.mojito)
    await expect(send(guest, [dish('mojito')], { fulfilment: pickup })).rejects.toMatchObject({
      code: 'not_sold_here',
    })
    await expect(send(guest, [latte()])).rejects.toMatchObject({ code: 'fulfilment_needed' })

    await send(guest, [latte()], { fulfilment: pickup })
    await send(guest, [latte()], { fulfilment: pickup })
    const orders = await webOrders()
    expect(orders.map((o) => [o.channel, o.customerName, o.phone, o.tableIds.length])).toEqual([
      ['web', 'Noor', '+971503333333', 0],
      ['web', 'Noor', '+971503333333', 0],
    ])
    await send(guest, [latte()], { fulfilment: pickup })
    await expect(send(await visitor(), [latte()], { fulfilment: pickup })).rejects.toMatchObject({
      code: 'too_many_orders',
    })
    // Another visitor sees nothing of it.
    expect((await state(await visitor())).order).toBeNull()
  })

  it('adds the delivery fee to the bill, without service charge, and keeps the smallest order', async () => {
    await save()
    const guest = await visitor()
    await expect(send(guest, [latte()], { fulfilment: delivery })).rejects.toMatchObject({
      code: 'below_minimum',
    })
    await expect(send(guest, [pizza()], { fulfilment: { ...delivery, zone: 'Moon' } })).rejects.toMatchObject(
      {
        code: 'area_needed',
      },
    )
    await expect(send(guest, [latte({ qty: 20_000 })], { fulfilment: delivery })).rejects.toMatchObject({
      code: 'above_maximum',
    })
    expect(await board()).toEqual([])

    await send(guest, [pizza(), latte()], { fulfilment: delivery, expectedFils: 7_500 })
    const [order] = await webOrders()
    expect(order?.address).toBe('Marina: Tower 3, flat 1204')
    expect(order?.totals.totalFils).toBe(7_500)
    const kitchen = await company.owner.call(orderingApi.kitchen, { query: {} })
    expect(kitchen.tickets.flatMap((ticket) => ticket.lines)).toHaveLength(2)
  })

  it('keeps a later order from the kitchen until it is time', async () => {
    await save()
    const guest = await visitor()
    await expect(
      send(guest, [latte()], { fulfilment: { ...pickup, at: '2027-01-01T08:10:00Z' } }),
    ).rejects.toMatchObject({ code: 'too_soon' })
    await send(guest, [latte()], { fulfilment: { ...pickup, at: '2027-01-01T14:00:00Z' } })
    const kitchen = await company.owner.call(orderingApi.kitchen, { query: {} })
    expect(kitchen.tickets.map((ticket) => ticket.state)).toEqual(['held'])
  })

  it('waits for staff when the owner wants that, and a refused delivery owes no fee', async () => {
    await save({ acceptFirst: true })
    const guest = await visitor()
    expect((await send(guest, [pizza(), latte()], { fulfilment: delivery })).waiting).toBe(true)
    const [order] = await webOrders()
    await company.owner.call(orderingApi.acceptGuestLines, {
      params: { id: order?.id ?? '' },
      body: { accept: false },
    })
    expect((await state(guest)).order?.totals.totalFils).toBe(0)
  })

  it('is cancelled by staff with its fee', async () => {
    await save()
    await send(await visitor(), [pizza(), latte()], { fulfilment: delivery })
    const [order] = await webOrders()
    await company.owner.call(orderingApi.cancelOrder, {
      params: { id: order?.id ?? '' },
      body: { reason: 'Nobody answered', made: false },
    })
    expect(await board()).toEqual([])
    await t.drainEvents()
  })

  it('tells the guest on their own page when the driver could not deliver', async () => {
    await save()
    const guest = await visitor()
    await send(guest, [pizza(), latte()], { fulfilment: delivery })
    const number = (await state(guest)).order?.orderNumber
    const orderId = (await board()).find((o) => o.number === number)?.id as string
    const driverId = crypto.randomUUID()
    await company.owner.call(channelsApi.saveDriver, {
      params: { id: driverId },
      body: { name: 'Bilal Khan', expires: { licence: '2028-06-01', rider_permit: '2028-06-01' } },
    })
    await company.owner.call(channelsApi.assign, { params: { id: orderId }, body: { driverId } })
    const move = (to: 'out' | 'failed') =>
      company.owner.call(channelsApi.deliveryState, {
        params: { id: orderId },
        body: { state: to, anyway: true, reason: 'Nobody answered the door' },
      })
    expect((await state(guest)).order?.delivery).toBeNull()
    await move('out')
    expect((await state(guest)).order?.delivery).toBe('out')
    await move('failed')
    const seen = await state(guest)
    expect(seen.order?.delivery).toBe('failed')
    // Why it failed is the venue's own note, not for the page.
    expect(JSON.stringify(seen)).not.toContain('Nobody answered')
  })

  it('can be paid online when the owner allows it', async () => {
    await useTestGateway(company)
    await save({ onlinePayment: true })
    const guest = await visitor()
    await send(guest, [pizza(), latte()], { fulfilment: delivery })
    const started = await guest.call(api.pay, { body: { pay: { what: 'all' }, language: 'ar' } })
    await payOnline(t, started.payUrl)
    const after = await state(guest)
    expect(after).toMatchObject({ visit: 'open', order: { openFils: 0, paidFils: 7_500 } })
    expect(after.receipts).toHaveLength(1)
    await t.drainEvents()
  })
})

describe('the kiosk', () => {
  it('needs a paired device, so nobody orders at it from home', async () => {
    await expect(t.anonymous().call(api.kioskStart)).rejects.toMatchObject({ status: 401 })
  })
})
