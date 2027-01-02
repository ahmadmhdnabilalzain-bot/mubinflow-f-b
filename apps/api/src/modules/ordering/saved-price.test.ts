import { catalogApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A line saved unsent is charged at the price of the moment it is sent, and nobody is charged it unasked. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let waiter: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  waiter = await t.person(company, 'waiter')
  manager = await t.person(company, 'manager')
})

const newPrice = (priceFils: number) =>
  company.owner.call(catalogApi.editItems, { body: { itemIds: [menu.items.latte], changes: { priceFils } } })
const latte = () => ({
  menuItemId: menu.items.latte,
  qty: 2_000,
  options: [{ optionId: menu.options['Full fat'] ?? '', qty: 1 }],
})
const saved = async () => {
  const order = await waiter.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  // At the offer's price, and not sent.
  await newPrice(1_000)
  await waiter.call(orderingApi.addLines, { params: { id: order.id }, body: { lines: [latte()] } })
  await newPrice(2_000)
  return order.id
}
const read = async (id: string) => (await waiter.call(orderingApi.order, { params: { id } })).lines[0]

describe('a saved line whose price has moved', () => {
  it('is not sent until the waiter was told, and then at the price of now', async () => {
    const id = await saved()
    const asked = await waiter
      .call(orderingApi.send, { params: { id }, body: {} })
      .catch((e: { code: string; details: unknown }) => e)
    expect(asked).toMatchObject({
      code: 'price_moved',
      details: { lines: [{ name: 'Latte', wasFils: 1_000, nowFils: 2_000 }] },
    })
    const line = await read(id)
    expect(line).toMatchObject({ state: 'draft', unitPriceFils: 1_000 })
    await waiter.call(orderingApi.send, {
      params: { id },
      body: { prices: [{ lineId: line?.id ?? '', nowFils: 2_000 }] },
    })
    expect(await read(id)).toMatchObject({ state: 'sent', unitPriceFils: 2_000, amountFils: 4_000 })
  })

  it('is asked again when the price moved once more since the question', async () => {
    const id = await saved()
    const line = await read(id)
    await newPrice(2_500)
    await expect(
      waiter.call(orderingApi.send, {
        params: { id },
        body: { prices: [{ lineId: line?.id ?? '', nowFils: 2_000 }] },
      }),
    ).rejects.toMatchObject({ code: 'price_moved' })
  })

  it('is asked about also when it goes along with something new', async () => {
    const id = await saved()
    await expect(
      waiter.call(orderingApi.addLines, { params: { id }, body: { lines: [latte()], send: true } }),
    ).rejects.toMatchObject({ code: 'price_moved' })
  })

  it('keeps the promised price only by somebody who may change prices', async () => {
    const id = await saved()
    await expect(
      waiter.call(orderingApi.send, { params: { id }, body: { keepPrices: true } }),
    ).rejects.toMatchObject({ status: 403 })
    await manager.call(orderingApi.send, { params: { id }, body: { keepPrices: true } })
    expect(await read(id)).toMatchObject({ state: 'sent', unitPriceFils: 1_000 })
  })

  it('leaves a price somebody set by hand', async () => {
    const id = await saved()
    const line = await read(id)
    await manager.call(orderingApi.setPrice, {
      params: { id: line?.id ?? '' },
      body: { unitPriceFils: 1_500, reason: 'Promised at the door' },
    })
    await waiter.call(orderingApi.send, { params: { id }, body: {} })
    expect(await read(id)).toMatchObject({ state: 'sent', unitPriceFils: 1_500 })
  })
})
