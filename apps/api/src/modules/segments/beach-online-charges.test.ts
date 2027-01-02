import { beachPublicApi, hotelApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn, useTestGateway } from '../../../test/payments-fixture.ts'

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

describe('the price a guest sees online', () => {
  beforeAll(async () => {
    await useTestGateway(co)
    await co.owner.call(hotelApi.saveBeachPage, { body: { online: true, passItemIds: [menu.items.latte] } })
  })

  it('shows the guest what they will pay, with service charge and fee in it', async () => {
    await co.owner.call(taxApi.saveFeeSettings, {
      body: {
        validFrom: '2027-01-01',
        serviceChargeBp: 1_000,
        serviceChargeChannels: [],
        municipalityFeeBp: 700,
        feeOnServiceCharge: true,
        vatOnFee: true,
        priceBasis: 'vat_inclusive',
        acceptServiceChargeWarning: true,
      },
    })
    const day = '2027-01-09'
    const shown = await t.anonymous().call(beachPublicApi.page, { params: params(), query: { day } })
    const cabana = shown.spots[0]?.priceFils as number
    expect(cabana).toBeGreaterThan(4_500)
    const requestId = id()
    await book({ requestId, day, phone: '0509998877' })
    const { bookings } = await co.owner.call(hotelApi.beachDay, { query: { day } })
    const bill = await co.owner.call(paymentsApi.check, {
      params: { id: bookings.find((b) => b.id === requestId)?.checkId as string },
    })
    expect(bill.totalFils).toBe(cabana)
  })
})
