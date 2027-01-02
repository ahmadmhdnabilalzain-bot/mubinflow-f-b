import {
  catalogApi,
  floorApi,
  guestOrderingApi,
  identityApi,
  orderingApi,
  reservationsApi,
  taxApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder } from '../../../test/payments-fixture.ts'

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
      municipalityFeeBp: 700,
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
  expect(printed).toMatchObject({
    serviceChargeBp: 1_000,
    minimumChargeFils: 5_000,
    municipalityFeeBp: 700,
    feeInPrices: true,
  })

  // The bill says the minimum charge too.
  const { checkId } = await counterOrder(company.owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
  await company.owner.call(orderingApi.printBill, { params: { id: checkId } })
  const bill = await company.owner.call(orderingApi.bill, { params: { id: checkId } })
  expect(bill.minimumChargeFils).toBe(5_000)

  // The bag a guest may tick is whatever item the owner chose.
  await company.owner.call(guestOrderingApi.saveConsumerNotice, {
    body: { minimumChargeFils: 5_000, bagItemId: menu.items.latte },
  })
  const withBag = await guest.call(guestOrderingApi.shopInfo, { params: { branchId: company.branchId } })
  expect(withBag.notice.bagItemId).toBe(menu.items.latte)

  // Only somebody who sets up ordering may write what guests are told.
  const waiter = await t.person(company, 'waiter')
  await expect(
    waiter.call(guestOrderingApi.saveConsumerNotice, { body: { minimumChargeFils: null } }),
  ).rejects.toMatchObject({ status: 403 })
})

it('keeps an allergy a guest types only with a separate yes', async () => {
  await company.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 2, seats: 4 }] } })
  const guest = t.anonymous()
  const book = (agreed: boolean) =>
    guest.call(reservationsApi.onlineBook, {
      params: { branchId: company.branchId },
      body: {
        date: '2027-01-05',
        time: '20:00',
        partySize: 2,
        name: 'Noor',
        phone: '0505554433',
        language: 'en',
        allergies: ['peanuts'],
        ...(agreed ? { allergyConsent: true as const } : {}),
        requestKey: crypto.randomUUID(),
      },
    })
  await expect(book(false)).rejects.toMatchObject({ code: 'allergy_consent_needed' })
  await book(true)
  const audit = await company.owner.call(identityApi.listAudit, {
    query: { action: 'reservations.health_consent' },
  })
  expect(audit.items).toHaveLength(1)
})
