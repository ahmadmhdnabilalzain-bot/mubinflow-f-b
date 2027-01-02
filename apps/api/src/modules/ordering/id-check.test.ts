import {
  catalogApi,
  complianceApi,
  nightlifeApi,
  type OrderLineRequest,
  orderingApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { mayServe } from '../compliance/index.ts'
import { placeGuestOrder } from './index.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client & { userId: string }

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true })
  await company.owner.call(complianceApi.saveServing, { body: { alcoholSelfOrder: 'allow' } })
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  await t.drainEvents()
})
afterAll(() => t.close())

const line = (menuItemId: string): OrderLineRequest => ({ menuItemId, qty: 1_000 })
const open = (table: string) =>
  waiter.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [table] } })
const add = (orderId: string, lines: OrderLineRequest[]) =>
  waiter.call(orderingApi.addLines, { params: { id: orderId }, body: { lines, send: true } })
const check = (orderId: string, outcome: 'passed' | 'refused') =>
  waiter.call(orderingApi.idCheck, {
    params: { id: orderId },
    body: {
      kind: 'alcohol',
      outcome,
      document: outcome === 'passed' ? 'emirates_id' : 'none',
      reason: outcome === 'refused' ? 'no_id' : null,
    },
  })

describe('ID before alcohol (C7, D5)', () => {
  it('is asked once per order, by the server too, and written into the compliance log', async () => {
    const order = await open(tables.T1)
    await add(order.id, [line(menu.items.latte)])
    await expect(add(order.id, [line(menu.items.mojito)])).rejects.toMatchObject({
      code: 'id_check',
      details: { minAge: 21, kind: 'alcohol' },
    })
    expect((await check(order.id, 'passed')).idCheckedAge).toBe(21)
    await add(order.id, [line(menu.items.mojito)])
    await add(order.id, [line(menu.items.mojito)])
    const log = await company.owner.call(complianceApi.serving)
    expect(log.checks).toMatchObject([
      { kind: 'alcohol', outcome: 'passed', document: 'emirates_id', userName: 'Sara' },
    ])
  })

  it('does not let a refused guest be served', async () => {
    const order = await open(tables.T2)
    expect((await check(order.id, 'refused')).idCheckedAge).toBeNull()
    await expect(add(order.id, [line(menu.items.mojito)])).rejects.toMatchObject({ code: 'id_check' })
  })

  it('is asked of the waiter who accepts a guest’s drink', async () => {
    const placed = await t.as(company, (ctx) =>
      placeGuestOrder(ctx, { tableId: tables.T3, lines: [line(menu.items.mojito)] }),
    )
    const accept = () =>
      waiter.call(orderingApi.acceptGuestLines, { params: { id: placed.orderId }, body: { accept: true } })
    await expect(accept()).rejects.toMatchObject({ code: 'id_check' })
    await check(placed.orderId, 'passed')
    await accept()
  })
})

describe('the age for alcohol (D4)', () => {
  it('is 21 also where an emirate is only reported to allow 18', async () => {
    const rak = await t.company({ alcoholLicensed: true, emirate: 'RAK' })
    await rak.owner.call(complianceApi.saveServing, { body: { alcoholSelfOrder: 'allow' } })
    const theirs = await seedMenu(t, rak)
    const created = await rak.owner.call(catalogApi.createItem, {
      body: {
        brandId: theirs.brandId,
        name: 'Beer',
        nameAr: 'بيرة',
        type: 'alcohol',
        soldBy: 'portion',
        priceFils: 3_000,
        vatCategory: 'S',
        prepArea: 'bar',
        picture: null,
        allergens: [],
        allergensConfirmed: true,
        diets: [],
        tags: [],
        containsAlcohol: true,
        containsPork: false,
        minAge: null,
        calories: null,
        prepMinutes: null,
        barcode: null,
        sku: null,
        notInBranches: [],
        groupIds: [],
        comboSteps: [],
      },
    })
    const stored = await t.as(rak, (ctx) =>
      ctx.tx
        .selectFrom('catalog.item')
        .select('minAge')
        .where('id', '=', created.id)
        .executeTakeFirstOrThrow(),
    )
    expect(stored.minAge).toBe(21)
    // One saved with 18 before is still served from 21.
    await t.as(rak, (ctx) =>
      ctx.tx.updateTable('catalog.item').set({ minAge: 18 }).where('id', '=', theirs.items.mojito).execute(),
    )
    const order = await rak.owner.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
    const view = await t.as(rak, (ctx) =>
      placeGuestOrder(ctx, { orderId: order.id, channel: 'kiosk', lines: [line(theirs.items.mojito)] }),
    )
    const taken = await rak.owner.call(orderingApi.order, { params: { id: view.orderId } })
    expect(taken.lines[0]?.minAge).toBe(21)
  })
})

describe('Ras Al Khaimah, where the owner confirmed 18', () => {
  it('asks the ID for 18 at the till as at the door, and lets the owner keep alcohol off pick-up orders', async () => {
    const rak = await t.company({ alcoholLicensed: true, emirate: 'RAK' })
    const theirs = await seedMenu(t, rak)
    const drink = [line(theirs.items.mojito)]
    const ask = async () => {
      const order = await rak.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
      const add = () =>
        rak.owner.call(orderingApi.addLines, { params: { id: order.id }, body: { lines: drink, send: true } })
      return { order, add }
    }
    const before = await ask()
    await expect(before.add()).rejects.toMatchObject({ code: 'id_check', details: { minAge: 21 } })

    await rak.owner.call(nightlifeApi.saveSettings, {
      body: { ...(await rak.owner.call(nightlifeApi.settings)).settings, rakAge18: true },
    })
    const after = await ask()
    await expect(after.add()).rejects.toMatchObject({ code: 'id_check', details: { minAge: 18 } })
    const passed = await rak.owner.call(orderingApi.idCheck, {
      params: { id: after.order.id },
      body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
    })
    expect(passed.idCheckedAge).toBe(18)
    await after.add()

    await rak.owner.call(complianceApi.saveServing, { body: { alcoholPickup: 'allow' } })
    const phone = await t.as(rak, (ctx) => mayServe(ctx, { kind: 'alcohol', channel: 'phone' }))
    expect(phone).toMatchObject({ allowed: true, minAge: 18 })
    const { settings } = await rak.owner.call(complianceApi.serving)
    await rak.owner.call(complianceApi.saveServing, { body: { ...settings, alcoholPickup: 'block' } })
    for (const channel of ['phone', 'web'] as const) {
      expect(await t.as(rak, (ctx) => mayServe(ctx, { kind: 'alcohol', channel }))).toMatchObject({
        allowed: false,
        reason: 'not_in_delivery',
      })
    }
    expect(await t.as(rak, (ctx) => mayServe(ctx, { kind: 'alcohol', channel: 'waiter' }))).toMatchObject({
      allowed: true,
    })
  })
})
