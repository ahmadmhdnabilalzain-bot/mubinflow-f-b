import { catalogApi, orderingApi, type PromotionInput, paymentsApi, taxApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { seedTables } from './floor-fixture.ts'
import { type Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'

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
  await t.as(company, (ctx) => ctx.tx.updateTable('catalog.option').set({ nameAr: 'خيار' }).execute())
  await t.drainEvents()
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.as(company, async (ctx) => {
    await ctx.tx.updateTable('catalog.promotion').set({ status: 'archived' }).execute()
    await ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute()
  })
})

const offer = (over: Partial<z.input<typeof PromotionInput>>) =>
  company.owner.call(catalogApi.savePromotion, {
    params: { id: newId() },
    body: {
      name: 'Two for one',
      nameAr: 'اثنان بواحد',
      kind: 'buy_get',
      buyItemIds: [menu.items.latte],
      buyQty: 1,
      getItemIds: [menu.items.latte],
      getQty: 1,
      percentOff: 10_000,
      amountOff: null,
      code: null,
      maxPerOrder: null,
      maxPerDay: null,
      maxTotal: null,
      stackable: false,
      priority: 0,
      branchIds: null,
      channels: [],
      schedule: null,
      ...over,
    },
  })
const open = async (table: 'T1' | 'T2' | 'T3' | 'T4') =>
  (await waiter.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [tables[table]] } })).id
const add = (orderId: string, qty: number) =>
  waiter.call(orderingApi.addLines, {
    params: { id: orderId },
    body: { lines: [{ menuItemId: menu.items.latte, qty: qty * 1_000 }], send: true, holdCourses: [] },
  })
const get = (orderId: string) => waiter.call(orderingApi.order, { params: { id: orderId } })
const taken = async (orderId: string) => (await get(orderId)).totals.discountFils

describe('offers reach the bill', () => {
  it('makes the second one free as soon as it is ordered, and takes that back with it', async () => {
    await offer({})
    const id = await open('T1')
    await add(id, 1)
    expect(await taken(id)).toBe(0)
    const both = await add(id, 1)
    const price = both.lines[0]?.unitPriceFils ?? 0
    expect(both.totals.discountFils).toBe(price)
    expect(both.discounts.map((d) => d.reason)).toEqual(['Two for one'])
    // A person cannot take the offer off: it would only come back.
    await expect(
      company.owner.call(orderingApi.removeDiscount, { params: { id: both.discounts[0]?.id ?? '' } }),
    ).rejects.toMatchObject({ code: 'offer_discount' })

    await company.owner.call(orderingApi.cancelLine, {
      params: { id: both.lines[1]?.id ?? '' },
      body: { reason: 'Guest changed their mind', made: false },
    })
    expect(await taken(id)).toBe(0)
  })

  it('gives no more than the cap of the day', async () => {
    await offer({ name: 'First one only', maxPerDay: 1 })
    const first = await open('T2')
    const second = await open('T3')
    await add(first, 4)
    await add(second, 2)
    const price = (await get(first)).lines[0]?.unitPriceFils ?? 0
    expect(await taken(first)).toBe(price)
    expect(await taken(second)).toBe(0)
    const [row] = (await company.owner.call(catalogApi.listPromotions)).filter((p) => p.status === 'active')
    expect(row?.used).toBe(1)
  })

  it('writes down who typed a code', async () => {
    await offer({ name: 'Sorry', kind: 'coupon', buyItemIds: [], getItemIds: [], code: 'sorry100' })
    const id = await open('T1')
    await add(id, 1)
    await waiter.call(orderingApi.addCode, { params: { id }, body: { code: 'sorry100' } })
    const [entry] = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.audit')
        .select(['actorName', 'details'])
        .where('action', '=', 'ordering.code_added')
        .where('entityId', '=', id)
        .execute(),
    )
    expect(entry).toMatchObject({ actorName: 'Sara', details: { code: 'SORRY100' } })
  })

  it('marks a printed bill as replaced when a code changes it, until a new one is printed', async () => {
    await offer({
      name: 'Late',
      kind: 'coupon',
      buyItemIds: [],
      getItemIds: [],
      code: 'late10',
      percentOff: 1_000,
    })
    const id = await open('T1')
    const check = (await add(id, 1)).checks[0]?.id ?? ''
    await waiter.call(orderingApi.printBill, { params: { id: check } })
    await waiter.call(orderingApi.addCode, { params: { id }, body: { code: 'late10' } })
    expect((await get(id)).changedAfterBill).toBe(true)
    await waiter.call(orderingApi.printBill, { params: { id: check } })
    expect((await get(id)).changedAfterBill).toBe(false)
    const bill = await waiter.call(orderingApi.bill, { params: { id: check } })
    expect(bill).toMatchObject({ copy: true, replaces: true })
  })

  it('gives the use of a capped offer back when the order is cancelled', async () => {
    await offer({ name: 'Once a day', maxPerDay: 1 })
    const first = await open('T2')
    await add(first, 2)
    await company.owner.call(orderingApi.cancelOrder, {
      params: { id: first },
      body: { reason: 'Guest left', made: false },
    })
    const second = await open('T3')
    await add(second, 2)
    expect(await taken(second)).toBeGreaterThan(0)
  })

  it('takes a coupon typed on the order through to the tax invoice', async () => {
    await offer({
      name: 'Welcome',
      kind: 'coupon',
      buyItemIds: [],
      getItemIds: [],
      percentOff: 5_000,
      code: 'welcome50',
    })
    const id = await open('T4')
    const before = await add(id, 1)
    await expect(
      waiter.call(orderingApi.addCode, { params: { id }, body: { code: 'nothing' } }),
    ).rejects.toMatchObject({ code: 'code_unknown' })
    const after = await waiter.call(orderingApi.addCode, { params: { id }, body: { code: 'Welcome50' } })
    expect(after.totals.totalFils).toBe(Math.round(before.totals.totalFils / 2))

    await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    const check = after.checks[0]?.id ?? ''
    const due = (await company.owner.call(paymentsApi.check, { params: { id: check } })).cashDueFils
    const paid = await company.owner.call(paymentsApi.pay, {
      params: { id: check },
      body: { paymentId: newId(), method: 'cash', amountFils: due },
    })
    const { invoice } = await company.owner.call(taxApi.getInvoice, {
      params: { id: paid.invoiceId as string },
    })
    expect(invoice.totals.totalFils).toBe(after.totals.totalFils)
    // The milk chosen is on the invoice in both languages.
    expect(invoice.lines[0]?.options.map((o) => o.nameAr)).toEqual(['خيار'])
  })
})
