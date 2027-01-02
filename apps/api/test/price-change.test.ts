import { catalogApi, channelsApi, guestOrderingApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedApp } from './channels-fixture.ts'
import { shopVisitor } from './guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

/** A price can be changed at any moment by whoever has the right, and is true everywhere at once. */
let t: TestApp
let company: TestCompany
let menu: SeededMenu
let appId: string

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  await company.owner.call(guestOrderingApi.saveShop, { body: { enabled: true } })
  appId = (await seedApp(company)).id
  await company.owner.call(channelsApi.sendMenu, { params: { id: appId } })
  await t.drainEvents()
})
afterAll(() => t.close())

const latte = () => menu.items.latte
const usual = async () =>
  (await company.owner.call(catalogApi.getItem, { params: { id: latte() } })).priceFils
const onTill = async (channel: 'counter' | 'table_qr' | 'web' | 'kiosk' | 'aggregator') =>
  (await company.owner.call(catalogApi.sellableMenu, { query: { channel } })).items.find(
    (i) => i.id === latte(),
  )?.priceFils
const onGuestPhone = async () =>
  (await (await shopVisitor(t, company.branchId)).call(guestOrderingApi.menu)).items.find(
    (i) => i.id === latte(),
  )?.priceFils
const onApp = async () =>
  (await company.owner.call(channelsApi.menu, { params: { id: appId } })).items.find(
    (i) => i.menuItemId === latte(),
  )?.priceFils
const menusSent = () =>
  t.as(company, (ctx) =>
    ctx.tx
      .selectFrom('channels.reply')
      .select('content')
      .where('kind', '=', 'menu')
      .orderBy('queuedAt')
      .execute(),
  )
const change = (fils: number, when: { onDate?: string; atTime?: string } = {}) =>
  company.owner.call(catalogApi.editItems, {
    body: { itemIds: [latte()], changes: { prices: { [latte()]: fils } }, ...when },
  })

describe('changing a price', () => {
  it('is true at once on the till, table, shop, kiosk and delivery app, and says who did it', async () => {
    t.clock.advance({ minutes: 1 })
    await change(2_100)
    await t.drainEvents()
    for (const channel of ['counter', 'table_qr', 'web', 'kiosk', 'aggregator'] as const) {
      expect(await onTill(channel)).toBe(2_100)
    }
    expect(await onGuestPhone()).toBe(2_100)
    expect(await onApp()).toBe(2_100)
    // The app was given the new menu without anybody pressing a button.
    const last = (await menusSent()).at(-1)?.content as { items: { sku: string; priceFils: number }[] }
    expect(last.items.find((i) => i.sku === latte())?.priceFils).toBe(2_100)
    const [row] = await company.owner.call(catalogApi.priceHistory, { query: { itemId: latte() } })
    expect(row).toMatchObject({ newFils: 2_100, byName: 'Owner' })
  })

  it('leaves what is already ordered at its price', async () => {
    const { id } = await company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await company.owner.call(orderingApi.addLines, {
      params: { id },
      body: { lines: [{ menuItemId: latte(), qty: 1_000 }] },
    })
    t.clock.advance({ minutes: 1 })
    await change(2_500)
    const order = await company.owner.call(orderingApi.order, { params: { id } })
    expect(order.lines.map((l) => l.unitPriceFils)).toEqual([2_100])
  })

  it('refuses an order from a page that still shows the old price', async () => {
    const guest = await shopVisitor(t, company.branchId)
    const send = (expectedFils: number) =>
      guest.call(guestOrderingApi.send, {
        body: {
          lines: [{ menuItemId: latte(), qty: 1_000 }],
          fulfilment: { kind: 'pickup', at: null, name: 'Guest', phone: '0501234567' },
          expectedFils,
        },
      })
    await expect(send(2_100)).rejects.toMatchObject({ code: 'price_changed' })
    await expect(send(2_500)).resolves.toBeDefined()
  })

  it('can wait for Friday at six in the evening', async () => {
    // The clock of the tests starts on Friday 1 January 2027 at noon in Dubai.
    t.clock.set('2027-01-08T12:00:00+04:00')
    await expect(change(3_000, { onDate: '2027-01-08', atTime: '11:00' })).rejects.toMatchObject({
      code: 'date_passed',
    })
    await change(3_000, { onDate: '2027-01-08', atTime: '18:00' })
    t.clock.set('2027-01-08T17:59:00+04:00')
    await t.app.worker.runDueSchedules()
    expect(await usual()).toBe(2_500)
    t.clock.set('2027-01-08T18:00:00+04:00')
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect(await usual()).toBe(3_000)
    expect(await onApp()).toBe(3_000)
    expect((await company.owner.call(catalogApi.plannedChanges))[0]).toMatchObject({
      atTime: '18:00',
      status: 'done',
    })
  })

  it('puts an old price back only while nobody has changed it again', async () => {
    const back = (seen: number) =>
      company.owner.call(catalogApi.editItems, {
        body: {
          itemIds: [latte()],
          changes: { prices: { [latte()]: 2_500 } },
          expected: { [latte()]: seen },
        },
      })
    await expect(back(2_800)).rejects.toMatchObject({ code: 'prices_changed' })
    await back(3_000)
    expect(await usual()).toBe(2_500)
  })

  it('is refused to somebody without the right', async () => {
    const waiter = await t.person(company, 'waiter')
    await expect(
      waiter.call(catalogApi.editItems, { body: { itemIds: [latte()], changes: { priceFils: 1 } } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      waiter.call(catalogApi.editItems, {
        body: { itemIds: [latte()], changes: { prices: { [latte()]: 1 } } },
      }),
    ).rejects.toMatchObject({ status: 403 })
    expect(await usual()).toBe(2_500)
  })
})
