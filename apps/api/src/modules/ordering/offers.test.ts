import {
  catalogApi,
  devicesApi,
  guestOrderingApi as guestApi,
  type OfferSettings,
  orderingApi,
} from '@mubinflow/contracts'
import { localDate, newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { shopVisitor } from '../../../test/guest-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { useTestGateway } from '../../../test/payments-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client

const OFFER: OfferSettings = {
  enabled: true,
  percentBp: 1_000,
  validDays: 30,
  minOrderFils: 0,
  textEn: 'See you soon',
  textAr: 'نراكم قريبًا',
  channels: {
    takeaway: true,
    own_delivery: false,
    phone: false,
    web: false,
    counter: false,
    aggregator: false,
  },
}

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  await company.owner.call(guestApi.saveShop, { body: { enabled: true } })
  await company.owner.call(devicesApi.addPeripheral, {
    body: { kind: 'printer', name: 'Counter', connection: 'test', routes: [{ use: 'receipt' }] } as never,
  })
  await t.drainEvents()
})
afterAll(() => t.close())
beforeEach(() => offer())

const offer = (change: Partial<OfferSettings> = {}) =>
  company.owner.call(orderingApi.saveOffer, { body: { ...OFFER, ...change } })
const today = () => localDate(t.clock.now())
const report = () => company.owner.call(orderingApi.offerReport, { query: { from: today(), to: today() } })
const line = () => ({
  menuItemId: menu.items.latte,
  qty: 1_000,
  options: [{ optionId: menu.options['Full fat'] ?? '', qty: 1 }],
})

/** An order over the counter that is taken away. Returns its slip. */
async function takeaway(channel: 'takeaway' | 'aggregator' = 'takeaway') {
  const order = await waiter.call(orderingApi.openOrder, { body: { channel } })
  await waiter.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { send: true, holdCourses: [], lines: [{ ...line(), options: line().options }] },
  })
  await t.drainEvents()
  const slip = await company.owner.call(orderingApi.offerSlip, { params: { id: order.id } }).catch(() => null)
  return { order, slip }
}

async function online(code: string, phone: string) {
  const guest = await shopVisitor(t, company.branchId)
  const sent = await guest.call(guestApi.send, {
    body: { lines: [line()], offerCode: code, fulfilment: { kind: 'pickup', name: 'Noor', phone, at: null } },
  })
  const found = (await company.owner.call(orderingApi.board)).orders.find(
    (o) => o.number === sent.orderNumber,
  )
  return company.owner.call(orderingApi.order, { params: { id: found?.id ?? '' } })
}
const slips = () =>
  t.as(company, (ctx) =>
    ctx.tx.selectFrom('devices.job').select('title').where('sourceKey', 'like', 'offer:%').execute(),
  )

describe('slips that go out with orders', () => {
  it('are off until the owner chooses, channel by channel', async () => {
    await offer({ enabled: false })
    expect((await takeaway()).slip).toBeNull()
    await offer()
    expect((await takeaway('aggregator')).slip).toBeNull()
    await offer({ channels: { ...OFFER.channels, aggregator: true } })
    expect((await takeaway('aggregator')).slip?.code).toMatch(/^[2-9A-Z]{8}$/)
  })

  it('are made once for each order and printed', async () => {
    const before = (await slips()).length
    const { order, slip } = await takeaway()
    expect(slip).toMatchObject({ percentBp: 1_000, textEn: 'See you soon' })
    expect(slip?.shopUrl).toContain(`/order/${company.branchId}`)
    await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { send: true, holdCourses: [], lines: [line()] },
    })
    await t.drainEvents()
    expect((await slips()).length).toBe(before + 1)
  })

  it('do not go to tables', async () => {
    const order = await waiter.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T1] },
    })
    await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { send: true, holdCourses: [], lines: [line()] },
    })
    await t.drainEvents()
    await expect(
      company.owner.call(orderingApi.offerSlip, { params: { id: order.id } }),
    ).rejects.toMatchObject({ status: 404 })
  })
})

describe('a code typed into the online shop', () => {
  it('takes the share off the dishes, once for the code and once for the guest', async () => {
    const first = (await takeaway()).slip?.code ?? ''
    const second = (await takeaway()).slip?.code ?? ''
    const before = await report()
    const order = await online(`${first.slice(0, 4)}-${first.slice(4).toLowerCase()}`, '0504440001')
    const gross = order.lines.reduce((s, l) => s + l.grossFils, 0)
    expect(order.totals.discountFils).toBe(Math.round(gross / 10))

    await expect(online(first, '0504440002')).rejects.toMatchObject({ code: 'offer_used' })
    await expect(online(second, '0504440001')).rejects.toMatchObject({ code: 'offer_once' })
    await expect(online('NOSUCHCODE', '0504440003')).rejects.toMatchObject({ code: 'offer_unknown' })

    const after = await report()
    expect(after.redeemed).toBe(before.redeemed + 1)
    expect(after.salesFils - before.salesFils).toBe(gross - Math.round(gross / 10))
  })

  it('can be checked before ordering, and runs out', async () => {
    const code = (await takeaway()).slip?.code ?? ''
    const guest = await shopVisitor(t, company.branchId)
    await expect(guest.call(guestApi.checkOffer, { body: { code } })).resolves.toMatchObject({
      percentBp: 1_000,
    })
    t.clock.advance({ days: 31 })
    const later = await shopVisitor(t, company.branchId)
    await expect(later.call(guestApi.checkOffer, { body: { code } })).rejects.toMatchObject({
      code: 'offer_expired',
    })
    t.clock.advance({ days: -31 })
  })

  it('asks for the smallest order, and comes back when the order is cancelled', async () => {
    await offer({ minOrderFils: 100_000_00, textEn: 'Big order' })
    const big = (await takeaway()).slip?.code ?? ''
    await expect(online(big, '0504440004')).rejects.toMatchObject({ code: 'offer_minimum' })
    await offer({ textEn: 'Another' })
    const code = (await takeaway()).slip?.code ?? ''
    const order = await online(code, '0504440005')
    await company.owner.call(orderingApi.cancelOrder, {
      params: { id: order.id },
      body: { reason: 'Guest called', made: false },
    })
    await t.drainEvents()
    await expect(online(code, '0504440005')).resolves.toBeTruthy()
  })

  it('comes off before the money is asked for, where the shop takes it first', async () => {
    await offer({ textEn: 'Pay first' })
    const code = (await takeaway()).slip?.code ?? ''
    await useTestGateway(company)
    const now = await company.owner.call(guestApi.getShop)
    const {
      url: _,
      paused: __,
      busy: ___,
      ...shop
    } = now as typeof now & { url?: string; paused?: boolean; busy?: boolean }
    await company.owner.call(guestApi.saveShop, { body: { ...shop, payFirstPickup: true } })
    const order = await online(code, '0504440006')
    expect(order.totals.discountFils).toBeGreaterThan(0)
    const gross = order.lines.reduce((s, l) => s + l.grossFils, 0)
    expect(order.totals.totalFils).toBeLessThan(gross * 1.2)
    expect(order.totals.discountFils).toBe(Math.round(gross / 10))
  })
})

describe('the one code box of a guest', () => {
  const promotion = (over: Record<string, unknown>) =>
    company.owner.call(catalogApi.savePromotion, {
      params: { id: newId() },
      body: {
        name: 'Menu offer',
        nameAr: null,
        kind: 'coupon',
        buyItemIds: [],
        buyQty: 1,
        getItemIds: [],
        getQty: 1,
        percentOff: 5_000,
        amountOff: null,
        code: 'HALFOFF',
        maxPerOrder: null,
        maxPerDay: null,
        maxTotal: null,
        stackable: false,
        priority: 0,
        branchIds: null,
        channels: [],
        schedule: null,
        ...over,
      },
    })

  it('takes a coupon of the menu as well as the code from a slip', async () => {
    await promotion({})
    const guest = await shopVisitor(t, company.branchId)
    expect(await guest.call(guestApi.checkOffer, { body: { code: 'halfoff' } })).toMatchObject({
      percentBp: 5_000,
      minOrderFils: 0,
    })
    const order = await online('halfoff', '0504440011')
    expect(order.discounts.map((d) => d.reason)).toEqual(['Menu offer'])
    expect(order.totals.discountFils).toBe(Math.round((order.lines[0]?.unitPriceFils ?? 0) / 2))
  })

  it('never puts a slip code on top of, or in place of, a better offer', async () => {
    const { slip } = await takeaway()
    await promotion({
      name: 'Second free',
      kind: 'buy_get',
      code: null,
      percentOff: 10_000,
      buyItemIds: [menu.items.latte],
      getItemIds: [menu.items.latte],
    })
    const guest = await shopVisitor(t, company.branchId)
    await expect(
      guest.call(guestApi.send, {
        body: {
          lines: [{ ...line(), qty: 2_000 }],
          offerCode: slip?.code ?? '',
          fulfilment: { kind: 'pickup', name: 'Noor', phone: '0504440012', at: null },
        },
      }),
    ).rejects.toMatchObject({ code: 'offer_not_better' })
    // The code is still good for an order that has nothing better.
    await t.as(company, (ctx) =>
      ctx.tx.updateTable('catalog.promotion').set({ status: 'archived' }).execute(),
    )
    const order = await online(slip?.code ?? '', '0504440012')
    expect(order.discounts.map((d) => d.reason)).toEqual([`Code ${slip?.code}`])
  })
})
