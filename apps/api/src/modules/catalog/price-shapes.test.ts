import { catalogApi, guestOrderingApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shopVisitor } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  await company.owner.call(guestOrderingApi.saveShop, { body: { enabled: true } })
  await t.drainEvents()
})
afterAll(() => t.close())

const change = async (id: string, more: object) => {
  const { id: _, ...item } = await company.owner.call(catalogApi.getItem, { params: { id } })
  await company.owner.call(catalogApi.updateItem, { params: { id }, body: { ...item, ...more } as never })
}
const order = async (lines: object[]) => {
  const opened = await company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  return company.owner.call(orderingApi.addLines, {
    params: { id: opened.id },
    body: { lines, send: false } as never,
  })
}
const guestItem = async (id: string) => {
  const guest = await shopVisitor(t, company.branchId)
  return (await guest.call(guestOrderingApi.menu)).items.find((i) => i.id === id)
}

describe('a dish taken several at a time', () => {
  it('is refused below the number, on the till and from a phone alike', async () => {
    const id = menu.items.latte
    await change(id, { minQty: 2, perPerson: true, groupIds: [] })
    await expect(order([{ menuItemId: id, qty: 1_000, options: [] }])).rejects.toMatchObject({
      code: 'minimum_portions',
    })
    await expect(order([{ menuItemId: id, qty: 2_000, options: [] }])).resolves.toBeTruthy()
    expect(await guestItem(id)).toMatchObject({ minQty: 2, perPerson: true })
  })
})

describe('a market price', () => {
  it('is typed by staff until it is set for the day, and guests are told to ask', async () => {
    const id = menu.items.margherita
    await change(id, { marketPrice: true, groupIds: [] })
    expect(await guestItem(id)).toMatchObject({ priced: false, askStaff: 'market' })
    await expect(order([{ menuItemId: id, qty: 1_000, options: [] }])).rejects.toMatchObject({
      code: 'price_needed',
    })
    const typed = await order([{ menuItemId: id, qty: 1_000, options: [], openPriceFils: 9_000 }])
    expect(typed.lines[0]?.unitPriceFils).toBe(9_000)

    expect(await company.owner.call(catalogApi.dayPrices)).toMatchObject([{ itemId: id, priceFils: null }])
    await company.owner.call(catalogApi.setDayPrice, { body: { itemId: id, priceFils: 7_500 } })
    await company.owner.call(catalogApi.setDayPrice, { body: { itemId: id, priceFils: 8_000 } })
    expect(await guestItem(id)).toMatchObject({ priced: true, askStaff: null, priceFils: 8_000 })
    // Once set, nobody can type another figure past it.
    const sold = await order([{ menuItemId: id, qty: 1_000, options: [], openPriceFils: 1 }])
    expect(sold.lines[0]?.unitPriceFils).toBe(8_000)
  })

  it('ends with the business day', async () => {
    const id = menu.items.margherita
    t.clock.advance({ days: 1 })
    expect(await guestItem(id)).toMatchObject({ priced: false })
  })

  it('is set only by someone who may change prices, and only for a dish sold so', async () => {
    const waiter = await t.person(company, 'waiter')
    await expect(
      waiter.call(catalogApi.setDayPrice, { body: { itemId: menu.items.margherita, priceFils: 1 } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      company.owner.call(catalogApi.setDayPrice, { body: { itemId: menu.items.steak, priceFils: 1 } }),
    ).rejects.toMatchObject({ status: 404 })
  })
})

describe('a price per 100 grams', () => {
  it('is kept per kilogram and shown per 100 g, and the line costs by weight', async () => {
    const id = menu.items.steak
    await change(id, { priceUnit: '100g', priceFils: 32_000 })
    expect(await guestItem(id)).toMatchObject({ priceUnit: '100g', soldBy: 'weight', priceFils: 32_000 })
    // 250 g.
    const sold = await order([{ menuItemId: id, qty: 250_000, options: [] }])
    expect(sold.lines[0]?.unitPriceFils).toBe(32_000)
    const printed = await company.owner.call(catalogApi.printableMenu, { params: { id: menu.menuId } })
    const dish = printed.sections.flatMap((s) => s.items).find((i) => i.id === id)
    expect(dish).toMatchObject({ priceUnit: '100g' })
  })
})

describe('a happy hour that leaves some dishes out', () => {
  it('takes the price off the rest of the kind only', async () => {
    await company.owner.call(catalogApi.savePriceRule, {
      params: { id: '00000000-0000-7000-8000-00000000c0de' },
      body: {
        name: 'Half price drinks',
        nameAr: 'المشروبات بنصف السعر',
        itemIds: [],
        sectionIds: [],
        itemTypes: ['drink', 'food'],
        excludeItemIds: [menu.items.lunch],
        branchIds: null,
        channels: [],
        schedule: null,
        kind: 'percent_off',
        value: 5_000,
        priority: 0,
      },
    })
    const { items } = await company.owner.call(catalogApi.sellableMenu, { query: { channel: 'waiter' } })
    const price = (id: string) => items.find((i) => i.id === id)?.priceFils
    expect(price(menu.items.latte)).toBe(1_000)
    expect(price(menu.items.lunch)).toBe(5_900)
  })
})
