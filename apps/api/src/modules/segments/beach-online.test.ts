import { beachPublicApi, hotelApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let co: TestCompany
let menu: SeededMenu
const spot = id()
beforeAll(async () => {
  t = await createTestApp()
  co = await t.company({ venueTypes: ['beach_club'] })
  menu = await seedMenu(t, co)
  await giveTrn(co)
  await co.owner.call(hotelApi.saveSpot, {
    params: { id: spot },
    body: { name: 'A1', kind: 'cabana', col: 1, row: 1, menuItemId: menu.items.margherita },
  })
})
afterAll(() => t.close())

const params = () => ({ branchId: co.branchId })
const book = (extra: Record<string, unknown> = {}) =>
  t.anonymous().call(beachPublicApi.book, {
    params: params(),
    body: {
      requestId: id(),
      day: '2027-01-02',
      spotId: spot,
      name: 'Dana',
      phone: '0501234567',
      persons: 2,
      language: 'en',
      ...extra,
    },
  })
const page = () => t.anonymous().call(beachPublicApi.page, { params: params(), query: { day: '2027-01-02' } })

describe('a guest books a sunbed online', () => {
  it('has no page until it is switched on, and it cannot be without a payment company', async () => {
    await expect(page()).rejects.toMatchObject({ code: 'not_found' })
    const save = () =>
      co.owner.call(hotelApi.saveBeachPage, { body: { online: true, passItemIds: [menu.items.latte] } })
    await expect(save()).rejects.toMatchObject({ code: 'online_payments_off' })
    await useTestGateway(co)
    await save()
    const open = await page()
    expect(open.spots).toMatchObject([{ name: 'A1', priceFils: 4_500 }])
    expect(open.passes).toMatchObject([{ priceFils: 2_000 }])
  })

  it('pays first, holds the place meanwhile and is booked to the books', async () => {
    const requestId = id()
    const { payUrl } = await book({ requestId })
    // Pressing Pay again gives the same page, and the place is no longer offered.
    expect((await book({ requestId })).payUrl).toBe(payUrl)
    expect((await page()).spots).toEqual([])
    await expect(book({ phone: '0507654321' })).rejects.toMatchObject({ code: 'spot_taken' })
    const status = () => t.anonymous().call(beachPublicApi.status, { params: { ...params(), id: requestId } })
    expect(await status()).toMatchObject({ status: 'waiting', spot: 'A1' })
    await payOnline(t, payUrl)
    await t.drainEvents()
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect(await status()).toMatchObject({ status: 'paid' })
    const b = await books(co, '2027-01-01')
    expect(Object.values(b).reduce((s, x) => s + x, 0)).toBe(0)
    expect(b['Online payments not yet paid out'] ?? Object.values(b).find((v) => v === 4_500)).toBe(4_500)
  })

  it('frees the place when nobody pays, and does not let one number hold many', async () => {
    const day = '2027-01-03'
    const requestId = id()
    await book({ day, requestId, phone: '0509999999' })
    await book({ day, spotId: null, menuItemId: menu.items.latte, phone: '0509999999' })
    await expect(
      book({ day, spotId: null, menuItemId: menu.items.latte, phone: '0509999999' }),
    ).rejects.toMatchObject({ code: 'pay_the_others' })
    t.clock.advance({ minutes: 60 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    const status = await t.anonymous().call(beachPublicApi.status, { params: { ...params(), id: requestId } })
    expect(status.status).toBe('cancelled')
    const open = await t.anonymous().call(beachPublicApi.page, { params: params(), query: { day } })
    expect(open.spots).toHaveLength(1)
  })

  it('cannot be kept sold out by somebody who never pays, with number after number', async () => {
    const answers: string[] = []
    for (let i = 0; i < 12; i++) {
      answers.push(
        await book({
          day: '2027-01-05',
          spotId: null,
          menuItemId: menu.items.latte,
          phone: `05088000${10 + i}`,
        })
          .then(() => 'ok')
          .catch((e: { code: string }) => e.code),
      )
    }
    expect(answers.filter((a) => a === 'ok')).toHaveLength(10)
    expect(answers.at(-1)).toBe('too_many_unpaid')
    // What nobody pays is given up, and the page takes bookings again.
    t.clock.advance({ minutes: 60 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    await expect(book({ day: '2027-01-05', phone: '0508899999' })).resolves.toHaveProperty('payUrl')
  })

  it('sells only passes the venue offers online', async () => {
    await expect(
      book({ spotId: null, menuItemId: menu.items.mojito, phone: '0501111111' }),
    ).rejects.toMatchObject({
      code: 'pass_needed',
    })
  })
})
