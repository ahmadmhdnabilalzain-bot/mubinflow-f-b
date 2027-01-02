import { orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** What is typed and not sent stays on its device. Everybody else is told that it exists. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let waiter: Awaited<ReturnType<TestApp['person']>>
let cashier: Awaited<ReturnType<TestApp['person']>>
const phone = crypto.randomUUID()

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  cashier = await t.person(company, 'cashier')
})

const openOrder = () => waiter.call(orderingApi.openOrder, { body: { channel: 'counter' } })
const note = (id: string, items: number, holder = phone) =>
  waiter.call(orderingApi.noteUnsent, { params: { id }, body: { holder, items } })
const seen = async (id: string) => (await cashier.call(orderingApi.order, { params: { id } })).unsent
const onBoard = async (id: string) =>
  (await cashier.call(orderingApi.board, {})).orders.find((o) => o.id === id)?.unsent

describe('a basket not yet sent', () => {
  it('is shown to others with whose it is, and gone once it is sent', async () => {
    const order = await openOrder()
    await note(order.id, 2)
    await note(order.id, 3)
    const shown = [{ holder: phone, by: 'Sara', items: 3, at: '2027-01-01T08:00:00.000Z' }]
    expect(await seen(order.id)).toEqual(shown)
    expect(await onBoard(order.id)).toEqual(shown)
    await note(order.id, 0)
    expect(await seen(order.id)).toEqual([])
    expect(await onBoard(order.id)).toEqual([])
  })

  it('keeps one note for each device and never touches the order itself', async () => {
    const order = await openOrder()
    await note(order.id, 1)
    await note(order.id, 2, crypto.randomUUID())
    expect(await seen(order.id)).toHaveLength(2)
    const full = await cashier.call(orderingApi.order, { params: { id: order.id } })
    expect(full.lines).toEqual([])
    expect(full.totals.totalFils).toBe(0)
  })

  it('says nothing about an order that is over', async () => {
    const order = await waiter.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: false },
    })
    await note(order.id, 1)
    const manager = await t.person(company, 'manager')
    await manager.call(orderingApi.cancelOrder, { params: { id: order.id }, body: { reason: 'Left' } })
    expect(await seen(order.id)).toEqual([])
    await note(order.id, 1)
    expect(await seen(order.id)).toEqual([])
  })

  it('is not for another company', async () => {
    const order = await openOrder()
    const other = await t.company()
    await expect(
      other.owner.call(orderingApi.noteUnsent, {
        params: { id: order.id },
        body: { holder: phone, items: 1 },
      }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })
})
