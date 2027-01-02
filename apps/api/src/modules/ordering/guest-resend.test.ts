import { guestOrderingApi as api, orderingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { kioskVisitor, phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** The answer to "send" got lost and the same basket comes again, also from a page that was loaded anew. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  await company.owner.call(api.saveSettings, {
    body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true },
  })
})
afterAll(() => t.close())

const latte = (key = newId(), qty = 1_000) => ({
  key,
  menuItemId: menu.items.latte,
  qty,
  options: [{ optionId: menu.options['Full fat'] ?? '' }],
})
const board = async () => (await company.owner.call(orderingApi.board)).orders
const dishes = async (orderId: string) => {
  const order = await company.owner.call(orderingApi.order, { params: { id: orderId } })
  return order.lines.reduce((sum, l) => sum + l.qty, 0)
}
const onTable = async (table: string) => (await board()).find((o) => o.tableIds.includes(table))?.id ?? ''

describe('a basket sent twice', () => {
  it('is on the table once, and the second answer is the first one', async () => {
    const guest = await phoneAt(t, company, tables.T1 ?? '')
    const lines = [latte()]
    const first = await guest.call(api.send, { body: { lines } })
    await expect(guest.call(api.send, { body: { lines } })).resolves.toEqual(first)
    expect(await dishes(await onTable(tables.T1 ?? ''))).toBe(1_000)
    // What the phone asks on loading again.
    expect((await guest.call(api.state)).taken).toEqual([{ key: lines[0]?.key, qty: 1_000 }])
  })

  it('takes nothing when only part of it had arrived, and says which part', async () => {
    const guest = await phoneAt(t, company, tables.T2 ?? '')
    const first = latte()
    await guest.call(api.send, { body: { lines: [first] } })
    const more = [{ ...first, qty: 2_000 }, latte()]
    await expect(guest.call(api.send, { body: { lines: more } })).rejects.toMatchObject({
      code: 'already_sent',
    })
    expect(await dishes(await onTable(tables.T2 ?? ''))).toBe(1_000)
  })

  it('makes one order at a kiosk, where every sending is an order of its own', async () => {
    const guest = await kioskVisitor(t, company)
    const body = { lines: [latte()], name: 'Noor' }
    const before = (await board()).length
    const first = await guest.call(api.send, { body })
    const again = await guest.call(api.send, { body })
    expect(again.orderNumber).toBe(first.orderNumber)
    expect((await board()).length).toBe(before + 1)
  })
})
