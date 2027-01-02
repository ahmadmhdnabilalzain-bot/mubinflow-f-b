import { hotelApi, identityApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { packageUse } from './domain/hotel.ts'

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
const postings = () => hotel.owner.call(hotelApi.postings, { query: {} })

describe('package allowance', () => {
  it('is per person and never more than the bill', () => {
    expect(packageUse({ perPersonFils: 9_000, persons: 2, usedFils: 0, openFils: 5_000 })).toEqual({
      leftFils: 18_000,
      useFils: 5_000,
    })
    expect(packageUse({ perPersonFils: 9_000, persons: 1, usedFils: 9_500, openFils: 5_000 })).toEqual({
      leftFils: 0,
      useFils: 0,
    })
  })
})

describe('charging to a room', () => {
  it('invoices the bill, sends it to the hotel once and owes it in the books', async () => {
    const bill = await order()
    const paymentId = id()
    const body = { paymentId, room: '103', guestName: 'S. Rao', amountFils: bill.totalFils, tipFils: 500 }
    const first = await hotel.owner.call(hotelApi.chargeRoom, { params: { id: bill.checkId }, body })
    expect(first.openFils).toBe(0)
    expect(first.invoiceId).toBeTruthy()
    // The till sends it again after a lost answer.
    const again = await hotel.owner.call(hotelApi.chargeRoom, { params: { id: bill.checkId }, body })
    expect(again.invoiceId).toBe(first.invoiceId)
    await t.drainEvents()
    const rows = (await postings()).filter((p) => p.room === '103')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'charge', state: 'sent', amountFils: bill.totalFils + 500 })
    const b = await books(hotel, '2027-01-01')
    expect(b['Owed by account customers']).toBe(bill.totalFils + 500)

    await hotel.owner.call(paymentsApi.refund, {
      params: { id: first.invoiceId as string },
      body: { refundId: id(), reason: 'Wrong room', tips: true },
    })
    await t.drainEvents()
    const after = (await postings()).filter((p) => p.room === '103')
    expect(after.find((p) => p.kind === 'reversal')).toMatchObject({ state: 'sent' })
    expect((await books(hotel, '2027-01-01'))['Owed by account customers'] ?? 0).toBe(0)
  })

  it('refuses an empty room, and keeps a charge the hotel refused for a person to see', async () => {
    const bill = await order()
    await expect(
      hotel.owner.call(hotelApi.chargeRoom, {
        params: { id: bill.checkId },
        body: { paymentId: id(), room: '900', guestName: 'Nobody', amountFils: bill.totalFils },
      }),
    ).rejects.toMatchObject({ code: 'room_not_occupied' })
    await hotel.owner.call(hotelApi.chargeRoom, {
      params: { id: bill.checkId },
      body: { paymentId: id(), room: '130', guestName: 'Gone', amountFils: bill.totalFils },
    })
    await t.drainEvents()
    const [failed] = (await postings()).filter((p) => p.state === 'failed')
    expect(failed).toMatchObject({ room: '130' })
    await hotel.owner.call(hotelApi.retryPosting, {
      params: { id: failed?.id as string },
      body: { byHand: true },
    })
    expect((await postings()).find((p) => p.id === failed?.id)?.state).toBe('by_hand')
  })

  it('closes the till’s free-text room charge while a hotel system is connected', async () => {
    const bill = await order()
    const pay = () =>
      hotel.owner.call(paymentsApi.pay, {
        params: { id: bill.checkId },
        body: { paymentId: id(), method: 'room_charge', amountFils: bill.totalFils, detail: '104' },
      })
    await expect(pay()).rejects.toMatchObject({ code: 'use_room_charge' })
    await hotel.owner.call(hotelApi.saveSettings, { body: { provider: 'none' } })
    expect((await pay()).openFils).toBe(0)
    await hotel.owner.call(hotelApi.saveSettings, { body: { provider: 'test' } })
  })

  it('needs the permission for money the till never sees, or a manager', async () => {
    const waiter = await t.person(hotel, 'waiter')
    const bill = await order()
    await expect(
      waiter.call(hotelApi.chargeRoom, {
        params: { id: bill.checkId },
        body: { paymentId: id(), room: '101', guestName: 'A', amountFils: bill.totalFils },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('takes what the package covers once a day, and the invoice keeps its full value', async () => {
    // Room 104: two people, breakfast at 30 dirhams each.
    const bill = await order()
    const paymentId = id()
    const used = await hotel.owner.call(hotelApi.chargePackage, {
      params: { id: bill.checkId },
      body: { paymentId, room: '104' },
    })
    expect(used.usedFils).toBe(Math.min(6_000, bill.totalFils))
    const again = await hotel.owner.call(hotelApi.chargePackage, {
      params: { id: bill.checkId },
      body: { paymentId, room: '104' },
    })
    expect(again.usedFils).toBe(used.usedFils)
    const looked = await hotel.owner.call(hotelApi.room, { params: { room: '104' } })
    expect(looked.packageLeftFils).toBe(6_000 - used.usedFils)
    await expect(
      hotel.owner.call(hotelApi.chargePackage, {
        params: { id: (await order()).checkId },
        body: { paymentId: id(), room: '107' },
      }),
    ).resolves.toBeTruthy()
    // Room 107 has one person: 30 dirhams, all of it used by now.
    await expect(
      hotel.owner.call(hotelApi.chargePackage, {
        params: { id: (await order()).checkId },
        body: { paymentId: id(), room: '107' },
      }),
    ).rejects.toMatchObject({ code: 'package_used' })
    await expect(
      hotel.owner.call(hotelApi.chargePackage, {
        params: { id: (await order()).checkId },
        body: { paymentId: id(), room: '102' },
      }),
    ).rejects.toMatchObject({ code: 'no_package' })
  })
})

describe('giving back what a package paid', () => {
  it('lowers what the hotel is billed and sends nothing to the room', async () => {
    const bill = await order()
    const used = await hotel.owner.call(hotelApi.chargePackage, {
      params: { id: bill.checkId },
      body: { paymentId: id(), room: '110' },
    })
    const rest = used.openFils
    if (rest > 0) {
      await hotel.owner.call(paymentsApi.openShift, { body: { drawer: 'Bar', floatFils: 100_000 } })
      await hotel.owner.call(paymentsApi.pay, {
        params: { id: bill.checkId },
        body: { paymentId: id(), method: 'cash', amountFils: rest, tenderedFils: rest },
      })
    }
    const paid = await hotel.owner.call(orderingApi.order, { params: { id: bill.order.id } })
    await hotel.owner.call(paymentsApi.refund, {
      params: { id: paid.checks[0]?.invoiceId as string },
      body: { refundId: id(), reason: 'Not served' },
    })
    await t.drainEvents()
    const rows = (await postings()).filter((p) => p.room === '110')
    const back = rows.find((p) => p.kind === 'reversal')
    expect(back).toMatchObject({ packageBilled: true, state: 'by_hand', reference: null })
    expect(back?.amountFils).toBe(used.usedFils)
  })
})

describe('sunbeds and day passes', () => {
  it('sells a sunbed once, opens a bill and marks it paid', async () => {
    const spotId = id()
    await hotel.owner.call(hotelApi.saveSpot, {
      params: { id: spotId },
      body: { name: 'A1', kind: 'sunbed', col: 1, row: 1, menuItemId: menu.items.latte },
    })
    const day = '2027-01-01'
    const input = { spotId, day, name: 'Sara', persons: 2 }
    const booked = await hotel.owner.call(hotelApi.book, { params: { id: id() }, body: input })
    expect(booked.paid).toBe(false)
    await expect(
      hotel.owner.call(hotelApi.book, { params: { id: id() }, body: input }),
    ).rejects.toMatchObject({ code: 'spot_taken' })
    await hotel.owner.call(paymentsApi.openShift, { body: { drawer: 'Beach', floatFils: 0 } })
    const due = (await hotel.owner.call(paymentsApi.check, { params: { id: booked.checkId as string } }))
      .cashDueFils
    await hotel.owner.call(paymentsApi.pay, {
      params: { id: booked.checkId as string },
      body: { paymentId: id(), method: 'cash', amountFils: due },
    })
    await t.drainEvents()
    const view = await hotel.owner.call(hotelApi.beachDay, { query: { day } })
    expect(view.bookings.find((b) => b.id === booked.id)?.paid).toBe(true)
    await expect(
      hotel.owner.call(hotelApi.setBookingStatus, {
        params: { id: booked.id },
        body: { status: 'cancelled' },
      }),
    ).rejects.toMatchObject({ code: 'refund_first' })
  })

  it('marks a split bill paid and frees the sunbed of a bill called off at the till', async () => {
    const spotId = id()
    await hotel.owner.call(hotelApi.saveSpot, {
      params: { id: spotId },
      body: { name: 'A3', kind: 'daybed', col: 3, row: 1, menuItemId: menu.items.latte },
    })
    const book = (day: string) =>
      hotel.owner.call(hotelApi.book, { params: { id: id() }, body: { spotId, day, name: 'N', persons: 1 } })
    const split = await book('2027-01-05')
    const order = await hotel.owner.call(orderingApi.split, {
      params: { id: split.orderId as string },
      body: { by: 'even', ways: 2 },
    })
    for (const check of order.checks.filter((c) => c.openFils > 0)) {
      const view = await hotel.owner.call(paymentsApi.check, { params: { id: check.id } })
      await hotel.owner.call(paymentsApi.pay, {
        params: { id: check.id },
        body: { paymentId: id(), method: 'cash', amountFils: view.cashDueFils },
      })
    }
    const called = await book('2027-01-06')
    await hotel.owner.call(orderingApi.cancelOrder, {
      params: { id: called.orderId as string },
      body: { reason: 'Changed plans', made: false },
    })
    await t.drainEvents()
    const day = (d: string) => hotel.owner.call(hotelApi.beachDay, { query: { day: d } })
    expect((await day('2027-01-05')).bookings).toMatchObject([{ paid: true }])
    expect((await day('2027-01-06')).bookings).toEqual([])
  })

  it('frees the sunbed again when an unpaid booking is cancelled, and refuses past days', async () => {
    const spotId = id()
    await hotel.owner.call(hotelApi.saveSpot, {
      params: { id: spotId },
      body: { name: 'A2', kind: 'cabana', col: 2, row: 1, menuItemId: menu.items.latte },
    })
    const input = { spotId, day: '2027-01-03', name: 'Omar', persons: 3 }
    const first = await hotel.owner.call(hotelApi.book, { params: { id: id() }, body: input })
    await hotel.owner.call(hotelApi.setBookingStatus, {
      params: { id: first.id },
      body: { status: 'cancelled' },
    })
    await hotel.owner.call(hotelApi.book, { params: { id: id() }, body: input })
    await expect(
      hotel.owner.call(hotelApi.book, { params: { id: id() }, body: { ...input, day: '2026-12-01' } }),
    ).rejects.toMatchObject({ code: 'day_past' })
  })
})

describe('other venues and companies', () => {
  it('does not offer it to a plain restaurant or show it to another company', async () => {
    const other = await t.company()
    await expect(other.owner.call(hotelApi.beachDay, { query: {} })).rejects.toMatchObject({
      code: 'pack_off',
    })
    const rival = await t.company({ venueTypes: ['beach_club'] })
    expect((await rival.owner.call(hotelApi.beachDay, { query: {} })).spots).toEqual([])
    expect(await rival.owner.call(hotelApi.postings, { query: {} })).toEqual([])
    expect((await rival.owner.call(identityApi.me)).company.id).not.toBe(hotel.companyId)
  })
})

describe('a bill refunded after it left the till', () => {
  it('drops a charge the hotel never took, so that nobody can send it later', async () => {
    const bill = await order()
    const chargeId = id()
    const first = await hotel.owner.call(hotelApi.chargeRoom, {
      params: { id: bill.checkId },
      body: { paymentId: chargeId, room: '130', guestName: 'Gone', amountFils: bill.totalFils },
    })
    await t.drainEvents()
    await hotel.owner.call(paymentsApi.refund, {
      params: { id: first.invoiceId as string },
      body: { refundId: id(), reason: 'Wrong room' },
    })
    await t.drainEvents()
    const rows = await postings()
    const charge = rows.find((p) => p.id === chargeId)
    expect(charge?.state).toBe('dropped')
    expect(rows.filter((p) => p.kind === 'reversal' && p.state === 'dropped')).toMatchObject([
      { amountFils: bill.totalFils, reference: null },
    ])
    await expect(
      hotel.owner.call(hotelApi.retryPosting, { params: { id: chargeId }, body: {} }),
    ).rejects.toMatchObject({ code: 'charge_refunded' })
  })

  it('lets the sunbed be cancelled and sold again once its money is back', async () => {
    const spotId = id()
    await hotel.owner.call(hotelApi.saveSpot, {
      params: { id: spotId },
      body: { name: 'R1', kind: 'sunbed', col: 5, row: 5, menuItemId: menu.items.latte },
    })
    const book = () =>
      hotel.owner.call(hotelApi.book, {
        params: { id: id() },
        body: { spotId, day: '2027-01-01', name: 'Maya', persons: 1 },
      })
    const booking = await book()
    await hotel.owner
      .call(paymentsApi.openShift, { body: { drawer: 'Beach', floatFils: 100_000 } })
      .catch(() => {})
    const bill = await hotel.owner.call(paymentsApi.check, { params: { id: booking.checkId as string } })
    await hotel.owner.call(paymentsApi.pay, {
      params: { id: booking.checkId as string },
      body: { paymentId: id(), method: 'cash', amountFils: bill.openFils, tenderedFils: bill.openFils },
    })
    await t.drainEvents()
    const cancel = () =>
      hotel.owner.call(hotelApi.setBookingStatus, {
        params: { id: booking.id },
        body: { status: 'cancelled' },
      })
    await expect(cancel()).rejects.toMatchObject({ code: 'refund_first' })
    const paid = await hotel.owner.call(paymentsApi.check, { params: { id: booking.checkId as string } })
    await hotel.owner.call(paymentsApi.refund, {
      params: { id: paid.invoiceId as string },
      body: { refundId: id(), reason: 'Rain' },
    })
    await t.drainEvents()
    await cancel()
    await expect(book()).resolves.toBeTruthy()
  })
})

describe('paying from a package is paying later', () => {
  it('needs the same approval as any other bill that is not paid at the till', async () => {
    const cashier = await t.person(hotel, 'cashier')
    await expect(
      cashier.call(hotelApi.chargePackage, {
        params: { id: (await order()).checkId },
        body: { paymentId: id(), room: '112' },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('the most a package pays on one bill', () => {
  it('holds however often the bill is charged', async () => {
    const [bb] = await hotel.owner.call(hotelApi.packages)
    await hotel.owner.call(hotelApi.savePackage, {
      params: { id: bb?.id ?? '' },
      body: { code: 'BB', name: 'Breakfast', perPersonFils: 50_000, limitPerBillFils: 1_000 },
    })
    const bill = await order()
    const charge = () =>
      hotel.owner.call(hotelApi.chargePackage, {
        params: { id: bill.checkId },
        body: { paymentId: id(), room: '109' },
      })
    expect((await charge()).usedFils).toBe(1_000)
    await expect(charge()).rejects.toMatchObject({ code: 'package_used' })
  })
})
