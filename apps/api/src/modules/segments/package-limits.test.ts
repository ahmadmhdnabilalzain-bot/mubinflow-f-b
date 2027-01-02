import { hotelApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let hotel: TestCompany
let menu: SeededMenu
const packageId = id()
beforeAll(async () => {
  t = await createTestApp()
  hotel = await t.company({ venueTypes: ['hotel_outlet'] })
  menu = await seedMenu(t, hotel)
  await giveTrn(hotel)
  await hotel.owner.call(hotelApi.saveSettings, { body: { provider: 'test' } })
})
afterAll(() => t.close())

const save = (extra: Record<string, unknown> = {}) =>
  hotel.owner.call(hotelApi.savePackage, {
    params: { id: packageId },
    body: { code: 'BB', name: 'Breakfast', perPersonFils: 10_000, ...extra },
  })
const order = (...items: string[]) =>
  counterOrder(
    hotel.owner,
    items.map((menuItemId) => ({ menuItemId, qty: 1_000 })),
  )
// Rooms of the practice hotel: an even number has two people.
const use = (checkId: string, room: string, children = 0) =>
  hotel.owner.call(hotelApi.chargePackage, {
    params: { id: checkId },
    body: { paymentId: id(), room, children },
  })

describe('what a package does not cover', () => {
  it('leaves excluded dishes to the guest', async () => {
    await save({ excludedItemIds: [menu.items.latte] })
    const bill = await order(menu.items.margherita, menu.items.latte)
    const used = await use(bill.checkId, '104')
    const check = await hotel.owner.call(paymentsApi.check, { params: { id: bill.checkId } })
    expect(used.usedFils).toBe(4_500)
    expect(check.openFils).toBe(2_000)
    // Asked again for the same bill, the excluded dish is still not taken.
    await expect(use(bill.checkId, '116')).rejects.toMatchObject({ code: 'package_covers_nothing' })
  })

  it('takes no more than the limit for one bill, and a child at the child rate', async () => {
    await save({ limitPerBillFils: 3_000 })
    expect((await use((await order(menu.items.margherita)).checkId, '110')).usedFils).toBe(3_000)
    await save({ perPersonFils: 4_000, childFils: 1_000 })
    const looked = await hotel.owner.call(hotelApi.room, { params: { room: '112' } })
    expect(looked).toMatchObject({ childRate: true })
    // One adult and one child of the two in the room: 40 + 10 dirhams.
    const used = await use((await order(menu.items.margherita, menu.items.margherita)).checkId, '112', 1)
    expect(used.usedFils).toBe(5_000)
  })

  it('is only good in its hours', async () => {
    // The clock stands at noon in the UAE.
    await save({ fromTime: '06:00', toTime: '11:00' })
    await expect(use((await order(menu.items.latte)).checkId, '116')).rejects.toMatchObject({
      code: 'package_hours',
    })
    await save({ fromTime: '06:00', toTime: '13:00' })
    expect((await use((await order(menu.items.latte)).checkId, '116')).usedFils).toBe(2_000)
  })
})

describe('the hours of a package', () => {
  it('hold for each dish by when it was ordered, not when the table opened', async () => {
    await save({ fromTime: '11:00', toTime: '13:00' })
    // Noon: one dish in the package's hours. Two in the afternoon: another, outside them.
    const bill = await order(menu.items.latte)
    t.clock.advance({ minutes: 120 })
    await hotel.owner.call(orderingApi.addLines, {
      params: { id: bill.order.id },
      body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
    })
    expect((await use(bill.checkId, '118')).usedFils).toBe(2_000)
    const late = await order(menu.items.latte)
    await expect(use(late.checkId, '118')).rejects.toMatchObject({ code: 'package_hours' })
    t.clock.advance({ minutes: -120 })
  })
})

describe('a child’s pass', () => {
  it('is told apart from an adult’s by its name', async () => {
    const beach = await t.company({ venueTypes: ['beach_club'] })
    const food = await seedMenu(t, beach)
    const bookingId = id()
    await beach.owner.call(hotelApi.book, {
      params: { id: bookingId },
      body: { spotId: null, menuItemId: food.items.latte, day: '2027-01-02', name: 'Omar', persons: 2 },
    })
    const day = await beach.owner.call(hotelApi.beachDay, { query: { day: '2027-01-02' } })
    expect(day.bookings.find((b) => b.id === bookingId)?.passName).toBe('Latte')
  })
})
