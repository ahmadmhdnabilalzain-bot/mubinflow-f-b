import { floorApi, orderingApi, surplusApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

// Leftovers sold at a lower price, for pick-up. Friday 1 January 2027, 21:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const COLLECT = '2027-01-01T18:00:00.000Z'
const USE_BY = '2027-01-01T20:00:00.000Z'

async function venue(on = true) {
  t.clock.set('2027-01-01T17:00:00Z')
  const company = await t.company()
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 1, seats: 4 }] } })
  const menu: SeededMenu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(surplusApi.saveSettings, { body: { on } })
  const { owner, branchId } = company
  const add = (more: Record<string, unknown> = {}) =>
    owner.call(surplusApi.add, {
      body: {
        menuItemId: menu.items.margherita,
        priceFils: 2_000,
        portions: 3,
        collectUntil: COLLECT,
        useBy: USE_BY,
        ...more,
      },
    })
  const guest = t.anonymous()
  const look = () => guest.call(surplusApi.guestView, { params: { branchId } })
  const take = async (qty: number, phone = '0501234567') => {
    const { offers } = await look()
    return guest.call(surplusApi.guestOrder, {
      params: { branchId },
      body: { lines: [{ surplusId: offers[0]?.id as string, qty }], name: 'Huda', phone, language: 'en' },
    })
  }
  return { company, owner, branchId, menu, add, look, take, guest }
}

const code = (work: Promise<unknown>) =>
  work.then(
    () => 'ok',
    (e: { code: string }) => e.code,
  )

describe('leftovers near closing', () => {
  it('sells at the offer’s price, and the kitchen gets it once paid', async () => {
    const v = await venue()
    await v.add()
    const [offer] = (await v.look()).offers
    expect(offer).toMatchObject({ priceFils: 2_000, menuPriceFils: 4_500, left: 3 })
    expect(offer?.allergens).toContain('milk')
    const made = await v.take(2)
    expect((await v.look()).offers[0]?.left).toBe(1)
    const status = () =>
      v.guest.call(surplusApi.guestStatus, { params: { branchId: v.branchId, orderId: made.orderId } })
    expect(await status()).toMatchObject({ state: 'unpaid' })
    expect((await v.owner.call(orderingApi.kitchen, { query: {} })).tickets).toEqual([])
    await payOnline(t, made.payUrl)
    await t.drainEvents()
    expect(await status()).toMatchObject({ state: 'paid' })
    const order = await v.owner.call(orderingApi.order, { params: { id: made.orderId } })
    expect(order.lines[0]).toMatchObject({ unitPriceFils: 2_000, qty: 2_000 })
    expect(order.totals.totalFils).toBe(4_000)
    expect((await v.owner.call(orderingApi.kitchen, { query: {} })).tickets).toHaveLength(1)
    expect((await v.owner.call(surplusApi.board)).offers[0]).toMatchObject({ taken: 2, portions: 3 })
  })

  it('gives the last portion to one of two phones, and frees what was not paid', async () => {
    const v = await venue()
    await v.add({ portions: 1 })
    const both = await Promise.all([code(v.take(1, '0501111111')), code(v.take(1, '0502222222'))])
    expect(both.toSorted()).toEqual(['ok', 'surplus_gone'])
    expect((await v.look()).offers).toEqual([])
    t.clock.set('2027-01-01T17:11:00Z')
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect((await v.look()).offers[0]?.left).toBe(1)
  })

  it('offers nothing past its use-by time, no alcohol, and nothing while switched off', async () => {
    const v = await venue()
    expect(await code(v.add({ collectUntil: '2027-01-01T21:00:00.000Z' }))).toBe('surplus_use_by')
    expect(await code(v.add({ priceFils: 4_500 }))).toBe('surplus_price')
    const alcohol = (await v.owner.call(surplusApi.board)).items.map((i) => i.id)
    expect(alcohol).not.toContain(v.menu.items.mojito)
    expect(await code(v.add({ menuItemId: v.menu.items.mojito }))).toBe('surplus_item')
    await v.add()
    t.clock.set('2027-01-01T18:01:00Z')
    expect((await v.look()).offers).toEqual([])
    t.clock.set('2027-01-01T17:00:00Z')
    await v.owner.call(surplusApi.saveSettings, { body: { on: false } })
    expect((await v.look()).offers).toEqual([])
  })
})
