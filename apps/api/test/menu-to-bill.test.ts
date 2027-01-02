import { catalogApi, floorApi, type OrderGuest, orderingApi, type PriceRuleInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { z } from 'zod'
import { seedTables } from './floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

// Guest profiles are another module's: only what the menu needs from them is set here.
const guests = new Map<string, OrderGuest>()
vi.mock('../src/modules/guests/index.ts', async (original) => ({
  ...(await original<typeof import('../src/modules/guests/index.ts')>()),
  guestForOrder: async (_ctx: unknown, id: string) => guests.get(id) ?? null,
}))

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  await t.drainEvents()
})
afterAll(() => t.close())

const at = (time: string) => t.clock.set(`2027-01-01T${time}:00+04:00`)
const areaOfTable = async (name: 'T1' | 'B1') =>
  (await company.owner.call(floorApi.listTables)).find((x) => x.name === name)?.areaId ?? ''
const rule = (body: Partial<z.input<typeof PriceRuleInput>>) =>
  company.owner.call(catalogApi.savePriceRule, {
    params: { id: newId() },
    body: {
      name: 'Rule',
      itemIds: [menu.items.latte],
      sectionIds: [],
      itemTypes: [],
      branchIds: null,
      channels: [],
      areaIds: null,
      guestTags: [],
      schedule: null,
      kind: 'fixed',
      value: 100,
      priority: 0,
      ...body,
    },
  })
const open = async (table: 'T1' | 'T2' | 'T3' | 'B1', guestId?: string) => {
  const opened = await waiter.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables[table]] },
  })
  if (guestId) {
    await waiter.call(orderingApi.attachGuest, { params: { id: opened.id }, body: { guestId } })
  }
  return opened
}
const order = (orderId: string) =>
  waiter.call(orderingApi.addLines, {
    params: { id: orderId },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true, holdCourses: [] },
  })
const prices = async (orderId: string) =>
  (await waiter.call(orderingApi.order, { params: { id: orderId } })).lines.map((l) => l.unitPriceFils)

describe('what the menu says is what the bill says', () => {
  it('charges the price of the part of the room, and of the guest group', async () => {
    at('10:00')
    await rule({ name: 'At the bar', areaIds: [await areaOfTable('B1')], value: 3_000 })
    await rule({ name: 'Neighbours', guestTags: ['Office Next Door'], value: 1_000 })
    const regular = newId()
    guests.set(regular, {
      id: regular,
      name: 'Rana',
      regularNumber: '7',
      vip: false,
      visits: 3,
      tags: ['office next door'],
      allergies: [],
      avoids: [],
      note: null,
      blocked: false,
    })
    const usual = (await open('T1')).id
    const atBar = (await open('B1')).id
    const neighbour = (await open('T2', regular)).id
    for (const id of [usual, atBar, neighbour]) await order(id)

    const [plain] = await prices(usual)
    expect(plain).not.toBe(3_000)
    expect(await prices(atBar)).toEqual([3_000])
    expect(await prices(neighbour)).toEqual([1_000])
    // The till is shown the same price it will charge.
    const till = await waiter.call(catalogApi.sellableMenu, {
      query: { channel: 'waiter', areaId: await areaOfTable('B1') },
    })
    expect(till.items.find((i) => i.id === menu.items.latte)?.priceFils).toBe(3_000)
  })

  it('keeps the happy-hour price on what was ordered in time, and charges the usual one after it', async () => {
    at('18:59')
    await rule({
      name: 'Happy hour',
      itemIds: [menu.items.latte],
      schedule: { days: [], from: '17:00', to: '19:00' },
      priority: 10,
      value: 500,
    })
    const id = (await open('T3')).id
    const offered = await waiter.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })
    expect(offered.items.find((i) => i.id === menu.items.latte)?.offer).toMatchObject({
      name: 'Happy hour',
      until: '2027-01-01T15:00:00.000Z',
    })
    await order(id)
    at('19:00')
    await order(id)
    const [inTime, after] = await prices(id)
    expect(inTime).toBe(500)
    expect(after).toBeGreaterThan(500)

    // The round is ordered again at what the menu says now, not at what it said then.
    at('19:05')
    await waiter.call(orderingApi.repeatRound, { params: { id }, body: { confirmAllergy: false } })
    expect((await prices(id)).at(-1)).toBe(after)
  })

  it('leaves a breakfast menu out outside its hours, on the till and for a phone that sends it anyway', async () => {
    at('08:00')
    const { id: menuId } = await company.owner.call(catalogApi.createMenu, {
      body: {
        brandId: (await waiter.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })).menus[0]
          ?.brandId as string,
        name: 'Breakfast',
        nameAr: 'الفطور',
        channels: [],
        branchIds: null,
        schedule: { days: [], from: '06:00', to: '11:00' },
      },
    })
    const section = await company.owner.call(catalogApi.createSection, {
      params: { id: menuId },
      body: { name: 'Eggs', nameAr: 'بيض' },
    })
    const { id: eggs } = await company.owner.call(catalogApi.createItem, {
      body: {
        brandId: (await company.owner.call(catalogApi.listMenus)).find((m) => m.id === menuId)
          ?.brandId as string,
        name: 'Shakshuka',
        nameAr: 'شكشوكة',
        type: 'food',
        soldBy: 'portion',
        priceFils: 3_200,
        vatCategory: 'S',
        prepArea: 'kitchen',
        picture: null,
        allergens: ['eggs'],
        allergensConfirmed: true,
        diets: [],
        tags: [],
        containsAlcohol: false,
        containsPork: false,
        minAge: null,
        calories: 420,
        prepMinutes: 10,
        barcode: null,
        sku: null,
        notInBranches: [],
        groupIds: [],
        comboSteps: [],
        sectionId: section.id,
      },
    })
    await company.owner.call(catalogApi.publishMenu, { params: { id: menuId } })
    const names = async () =>
      (await waiter.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })).menus.map((m) => m.name)
    expect(await names()).toContain('Breakfast')

    at('11:00')
    expect(await names()).not.toContain('Breakfast')
    const table = (await open('T1')).id
    await expect(
      waiter.call(orderingApi.addLines, {
        params: { id: table },
        body: { lines: [{ menuItemId: eggs, qty: 1_000 }], send: true, holdCourses: [] },
      }),
    ).rejects.toMatchObject({ code: 'not_sold_here' })
  })
})
