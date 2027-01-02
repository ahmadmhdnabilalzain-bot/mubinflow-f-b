import { foundApi as api, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** Lost and found: what was left behind, where and when, and who sat there. The clock starts at noon in Dubai. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
})
afterAll(() => t.close())

const sit = async (table: string, customerName: string, phone: string) => {
  const order = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [table] },
  })
  await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
  })
  await t.as(company, (ctx) =>
    ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ customerName, phone })
      .where('id', '=', order.id)
      .execute(),
  )
  return order.id
}

const found = (more: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  what: 'Black wallet',
  tableId: tables.T1 ?? null,
  place: null,
  photoFileId: null,
  ...more,
})

describe('lost and found', () => {
  it('keeps what was found once, and names who sat at that table that day', async () => {
    const order = await sit(tables.T1 ?? '', 'Sara', '+971501112233')
    await sit(tables.T2 ?? '', 'Omar', '+971502223344')
    t.clock.advance({ hours: 1 })
    const body = found()
    await company.owner.call(api.log, { body })
    await company.owner.call(api.log, { body })
    const { items } = await company.owner.call(api.list, { query: {} })
    expect(items).toMatchObject([{ what: 'Black wallet', tableName: 'T1', status: 'kept', askedAt: null }])

    const who = await company.owner.call(api.who, { params: { id: body.id } })
    expect(who.guests).toMatchObject([{ orderId: order, name: 'Sara', phone: '+971501112233' }])
  })

  it('keeps names and numbers from people who may not look guests up', async () => {
    const kitchen = await t.person(company, 'kitchen')
    const waiter = await t.person(company, 'waiter')
    const { items } = await waiter.call(api.list, { query: {} })
    const id = items[0]?.id ?? ''
    await expect(kitchen.call(api.who, { params: { id } })).rejects.toMatchObject({ status: 403 })
    expect((await waiter.call(api.who, { params: { id } })).guests).toHaveLength(1)
  })

  it('records that the guest was asked, and how it ended, once', async () => {
    const { items } = await company.owner.call(api.list, { query: {} })
    const id = items[0]?.id ?? ''
    const orderId = (await company.owner.call(api.who, { params: { id } })).guests[0]?.orderId ?? ''
    await company.owner.call(api.asked, { params: { id }, body: { orderId } })
    expect((await company.owner.call(api.list, { query: {} })).items[0]?.askedAt).not.toBeNull()
    await company.owner.call(api.close, { params: { id }, body: { status: 'returned', note: 'To Sara' } })
    await expect(
      company.owner.call(api.close, { params: { id }, body: { status: 'disposed' } }),
    ).rejects.toMatchObject({ code: 'found_closed' })
    expect((await company.owner.call(api.list, { query: {} })).items).toEqual([])
    const done = await company.owner.call(api.list, { query: { show: 'done' } })
    expect(done.items).toMatchObject([{ status: 'returned', note: 'To Sara' }])
  })

  it('asks nobody about something found away from a table, and belongs to its branch', async () => {
    const body = found({ tableId: null, place: 'Washroom', what: 'Scarf' })
    await company.owner.call(api.log, { body })
    expect((await company.owner.call(api.who, { params: { id: body.id } })).guests).toEqual([])
    const other = await t.company()
    await expect(other.owner.call(api.who, { params: { id: body.id } })).rejects.toMatchObject({
      status: 404,
    })
  })
})
