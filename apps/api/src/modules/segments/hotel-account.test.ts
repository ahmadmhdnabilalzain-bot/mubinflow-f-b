import { hotelApi, ledgerApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
const accountId = id()

let t: TestApp
let hotel: TestCompany
let menu: SeededMenu
beforeAll(async () => {
  t = await createTestApp()
  hotel = await t.company({ venueTypes: ['hotel_outlet'] })
  menu = await seedMenu(t, hotel)
  await giveTrn(hotel)
  await hotel.owner.call(ledgerApi.saveHouseAccount, {
    params: { id: accountId },
    body: { name: 'Marina Hotel', limitFils: null, termsDays: 30, blocked: false },
  })
  await hotel.owner.call(hotelApi.saveSettings, { body: { provider: 'test', accountId } })
  await hotel.owner.call(hotelApi.savePackage, {
    params: { id: id() },
    body: { code: 'BB', name: 'Breakfast', perPersonFils: 3_000 },
  })
})
afterAll(() => t.close())

const order = () => counterOrder(hotel.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
const statement = () => hotel.owner.call(ledgerApi.accountStatement, { params: { id: accountId }, query: {} })

describe('what the hotel owes', () => {
  it('lists room charges and package meals on its statement, and comes down when it pays', async () => {
    const settings = await hotel.owner.call(hotelApi.settings)
    expect(settings.accountId).toBe(accountId)

    const room = await order()
    const paymentId = id()
    const charge = { paymentId, room: '103', guestName: 'S. Rao', amountFils: room.totalFils, tipFils: 500 }
    await hotel.owner.call(hotelApi.chargeRoom, { params: { id: room.checkId }, body: charge })
    await hotel.owner.call(hotelApi.chargeRoom, { params: { id: room.checkId }, body: charge })

    const meal = await order()
    const used = await hotel.owner.call(hotelApi.chargePackage, {
      params: { id: meal.checkId },
      body: { paymentId: id(), room: '101' },
    })
    await t.drainEvents()

    const owed = room.totalFils + 500 + used.usedFils
    const before = await statement()
    expect(before.account.owedFils).toBe(owed)
    expect(before.lines.map((l) => l.amountFils).sort()).toEqual([room.totalFils + 500, used.usedFils].sort())
    // A closed bill shows its tax invoice; the package meal's bill is still open and shows its order.
    expect(before.lines.map((l) => l.number)).toContainEqual(expect.stringMatching(/-\d{6}$/))

    await hotel.owner.call(ledgerApi.receiveFromAccount, {
      params: { id: accountId },
      body: { method: 'bank', amountFils: owed, date: '2027-01-01' },
    })
    expect((await statement()).account.owedFils).toBe(0)
  })

  it('owes less when a room charge is given back', async () => {
    const bill = await order()
    const paymentId = id()
    const charged = await hotel.owner.call(hotelApi.chargeRoom, {
      params: { id: bill.checkId },
      body: { paymentId, room: '103', guestName: 'S. Rao', amountFils: bill.totalFils, tipFils: 0 },
    })
    await t.drainEvents()
    await hotel.owner.call(paymentsApi.refund, {
      params: { id: charged.invoiceId as string },
      body: { refundId: id(), reason: 'Wrong room' },
    })
    await t.drainEvents()
    expect((await statement()).account.owedFils).toBe(0)
  })
})

describe('charges made before the account was chosen', () => {
  it('are shown, and go on the account once when asked, less what was given back', async () => {
    await hotel.owner.call(hotelApi.saveSettings, { body: { accountId: null } })
    const before = (await statement()).account.owedFils
    const first = await order()
    const second = await order()
    const charge = (checkId: string, amountFils: number) =>
      hotel.owner.call(hotelApi.chargeRoom, {
        params: { id: checkId },
        body: { paymentId: id(), room: '103', guestName: 'S. Rao', amountFils, tipFils: 0 },
      })
    await charge(first.checkId, first.totalFils)
    const given = await charge(second.checkId, second.totalFils)
    await hotel.owner.call(paymentsApi.refund, {
      params: { id: given.invoiceId as string },
      body: { refundId: id(), reason: 'Wrong room' },
    })
    await t.drainEvents()

    await hotel.owner.call(hotelApi.saveSettings, { body: { accountId } })
    expect((await hotel.owner.call(hotelApi.settings)).unbookedFils).toBe(first.totalFils)
    await hotel.owner.call(hotelApi.bookEarlierCharges)
    await hotel.owner.call(hotelApi.bookEarlierCharges)
    await t.drainEvents()
    expect((await statement()).account.owedFils).toBe(before + first.totalFils)
    expect((await hotel.owner.call(hotelApi.settings)).unbookedFils).toBe(0)
  })
})
