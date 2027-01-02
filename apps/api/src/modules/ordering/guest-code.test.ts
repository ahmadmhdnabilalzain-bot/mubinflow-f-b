import { guestOrderingApi as api, floorApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { phoneAt } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A new code for a table ends what the old card started (audit 6). */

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

const latte = () => ({
  menuItemId: menu.items.latte,
  qty: 1_000,
  options: [{ optionId: menu.options['Full fat'] ?? '' }],
})
const newCode = async (table: string, endVisits?: boolean) => {
  t.clock.advance({ minutes: 1 })
  await company.owner.call(floorApi.replaceCode, {
    params: { id: table },
    ...(endVisits === undefined ? {} : { body: { endVisits } }),
  })
  t.clock.advance({ minutes: 1 })
}

describe('a new code for a table', () => {
  it('stops the phones that scanned the old one, and a new scan keeps the open bill', async () => {
    const old = await phoneAt(t, company, tables.T1 ?? '')
    await old.call(api.send, { body: { lines: [latte()] } })
    await newCode(tables.T1 ?? '')

    const ended = { status: 401, code: 'card_ended' }
    await expect(old.call(api.send, { body: { lines: [latte()] } })).rejects.toMatchObject(ended)
    await expect(old.call(api.state)).rejects.toMatchObject(ended)
    await expect(old.call(api.call, { body: { kind: 'waiter' } })).rejects.toMatchObject(ended)

    const again = await phoneAt(t, company, tables.T1 ?? '')
    expect((await again.call(api.state)).order?.lines).toHaveLength(1)
    await again.call(api.send, { body: { lines: [latte()] } })
    const orders = (await company.owner.call(orderingApi.board)).orders.filter((o) =>
      o.tableIds.includes(tables.T1 ?? ''),
    )
    expect(orders).toHaveLength(1)
  })

  it('leaves them where the person making it says so, and other tables alone', async () => {
    const kept = await phoneAt(t, company, tables.T2 ?? '')
    const other = await phoneAt(t, company, tables.T3 ?? '')
    await newCode(tables.T2 ?? '', false)
    await expect(kept.call(api.send, { body: { lines: [latte()] } })).resolves.toBeDefined()
    await newCode(tables.T2 ?? '')
    await expect(other.call(api.send, { body: { lines: [latte()] } })).resolves.toBeDefined()
  })
})

describe('paying on the phone', () => {
  it('is offered only while online payment is switched on', async () => {
    await company.owner.call(api.saveSettings, {
      body: { tableCheck: 'none', defaultMode: 'pay', areaModes: {}, callWaiter: true },
    })
    const guest = await phoneAt(t, company, tables.T4 ?? '')
    const offered = async () => (await guest.call(api.state)).canPayOnline
    expect(await offered()).toBe(false)
    await company.owner.call(paymentsApi.saveGateway, { body: { provider: 'test' } })
    expect(await offered()).toBe(true)
    await company.owner.call(paymentsApi.saveGateway, { body: { provider: null } })
    expect(await offered()).toBe(false)
  })
})
