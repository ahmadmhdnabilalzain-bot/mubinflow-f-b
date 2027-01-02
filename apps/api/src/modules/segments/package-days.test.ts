import { hotelApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let hotel: TestCompany
let menu: SeededMenu
beforeAll(async () => {
  t = await createTestApp()
  hotel = await t.company({ venueTypes: ['hotel_outlet'] })
  menu = await seedMenu(t, hotel)
  await giveTrn(hotel)
  await hotel.owner.call(hotelApi.saveSettings, { body: { provider: 'test' } })
  await hotel.owner.call(hotelApi.savePackage, {
    params: { id: id() },
    body: { code: 'BB', name: 'Breakfast', perPersonFils: 3_000 },
  })
})
afterAll(() => t.close())

const order = () => counterOrder(hotel.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
// Room 104 of the practice hotel: two people, so 60 dirhams a day.
const use = (checkId: string) =>
  hotel.owner.call(hotelApi.chargePackage, {
    params: { id: checkId },
    body: { paymentId: id(), room: '104' },
  })
const left = async () => (await hotel.owner.call(hotelApi.room, { params: { room: '104' } })).packageLeftFils

describe('a package across two days', () => {
  it('is charged for the day the meal was ordered, and gives a refund back to that day', async () => {
    const lastNight = await order()
    const first = await order()
    expect((await use(first.checkId)).usedFils).toBe(4_500)
    t.clock.advance({ days: 1 })
    // Ordered yesterday, settled this morning: yesterday had 15 dirhams left.
    expect((await use(lastNight.checkId)).usedFils).toBe(1_500)
    expect(await left()).toBe(6_000)

    const paid = await hotel.owner.call(orderingApi.order, { params: { id: first.order.id } })
    await hotel.owner.call(paymentsApi.openShift, { body: { drawer: 'Bar', floatFils: 100_000 } })
    await hotel.owner.call(paymentsApi.refund, {
      params: { id: paid.checks[0]?.invoiceId as string },
      body: { refundId: id(), reason: 'Not served' },
    })
    await t.drainEvents()
    // Yesterday's money does not become today's allowance.
    expect(await left()).toBe(6_000)
    const rows = await hotel.owner.call(hotelApi.postings, { query: {} })
    const back = rows.find((r) => r.kind === 'reversal')
    expect(back).toMatchObject({ kind: 'reversal', amountFils: 4_500, day: '2027-01-02' })
    expect(back?.invoiceNumber).toBeTruthy()
  })
})
