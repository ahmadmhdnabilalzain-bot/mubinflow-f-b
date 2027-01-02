import { orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { learnBoughtTogether } from './application/together.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true })
  menu = await seedMenu(t, company)
})
afterAll(() => t.close())

const sell = async (...items: string[]) => {
  const waiter = company.owner
  const order = await waiter.call(orderingApi.openOrder, { body: { channel: 'counter' } })
  await waiter.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: items.map((menuItemId) => ({ menuItemId, qty: 1_000 })), send: true },
  })
}

describe('suggestions from what is really sold', () => {
  it('are worked out from the branch’s own orders, and offered to those who take orders', async () => {
    for (let i = 0; i < 6; i++) await sell(menu.items.margherita, menu.items.latte)
    for (let i = 0; i < 6; i++) await sell(menu.items.margherita)
    for (let i = 0; i < 12; i++) await sell(menu.items.steak)
    expect(await company.owner.call(orderingApi.boughtTogether)).toEqual({ items: {} })
    await t.as(company, (ctx) => learnBoughtTogether(ctx))
    const waiter = await t.person(company, 'waiter')
    const { items } = await waiter.call(orderingApi.boughtTogether)
    expect(items[menu.items.latte]).toEqual([menu.items.margherita])
    expect(items[menu.items.steak]).toBeUndefined()
  })
})
