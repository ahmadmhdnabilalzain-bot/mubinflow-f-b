import { catalogApi, guestOrderingApi, reservationsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-04T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
})
afterAll(() => t.close())

it('tells a guest the minimum charge, the service charge, the licence and the shop’s terms before they buy', async () => {
  await company.owner.call(taxApi.saveFeeSettings, {
    body: {
      validFrom: '2027-01-04',
      serviceChargeBp: 1_000,
      serviceChargeChannels: [],
      municipalityFeeBp: 0,
      priceBasis: 'all_inclusive',
      feeOnServiceCharge: false,
      vatOnFee: false,
      acceptServiceChargeWarning: true,
    },
  })
  await t.as(company, (ctx) =>
    ctx.tx
      .updateTable('identity.branch')
      .set({ tradeLicenceNo: 'CN-1234567' })
      .where('id', '=', company.branchId)
      .execute(),
  )
  await company.owner.call(guestOrderingApi.saveShop, { body: { enabled: true } })
  await company.owner.call(guestOrderingApi.saveConsumerNotice, {
    body: { minimumChargeFils: 5_000, termsEn: 'Our terms', returnsAr: 'سياسة الإرجاع' },
  })

  const { rules } = await company.owner.call(reservationsApi.getRules)
  await company.owner.call(reservationsApi.saveRules, { body: { ...rules, online: true } })

  const guest = t.anonymous()
  const shop = await guest.call(guestOrderingApi.shopInfo, { params: { branchId: company.branchId } })
  expect(shop).toMatchObject({
    tradeLicenceNo: 'CN-1234567',
    notice: { minimumChargeFils: 5_000, termsEn: 'Our terms', returnsAr: 'سياسة الإرجاع' },
  })
  expect(shop.legalName).not.toBe('')
  const booking = await guest.call(reservationsApi.venue, { params: { branchId: company.branchId } })
  expect(booking.minimumChargeFils).toBe(5_000)
  const printed = await company.owner.call(catalogApi.printableMenu, { params: { id: menu.menuId } })
  expect(printed).toMatchObject({ serviceChargeBp: 1_000, minimumChargeFils: 5_000 })

  // Only somebody who sets up ordering may write what guests are told.
  const waiter = await t.person(company, 'waiter')
  await expect(
    waiter.call(guestOrderingApi.saveConsumerNotice, { body: { minimumChargeFils: null } }),
  ).rejects.toMatchObject({ status: 403 })
})
