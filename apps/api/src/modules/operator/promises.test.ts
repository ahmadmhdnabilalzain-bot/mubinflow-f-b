import { customersApi, resellerApi, subscriptionApi, upkeepApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import {
  operatorOwner,
  STAFF_PASSWORD,
  type StaffClient,
  signInStaff,
} from '../../../test/operator-fixture.ts'
import { withSystem } from '../../platform/db.ts'
import { beat } from '../upkeep/application/uptime.ts'
import { joinWindows } from './domain/notice.ts'

const business = {
  companyName: 'MubinFlow',
  legalName: 'MubinFlow LLC',
  trn: '100123456700003',
  address: 'Office 1, Dubai',
  emirate: 'DXB' as const,
  trialDays: 30,
  pausePercent: 25,
  supportPhone: '+971 4 000 0000',
  supportUrgentHours: 2,
  supportNormalHours: 24,
  uptimeTargetPercent: 99.5,
}

let t: TestApp
let seller: StaffClient
beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
  await seller.call(customersApi.saveSellerBusiness, { body: business })
})
afterAll(() => t.close())

describe('response times', () => {
  it('are shown to the seller’s customers as the seller set them', async () => {
    const company = await t.company()
    await t.drainEvents()
    const { support } = await company.owner.call(subscriptionApi.subscription)
    expect(support).toMatchObject({ urgentHours: 2, normalHours: 24 })
    expect(await seller.call(customersApi.sellerBusiness)).toMatchObject({
      supportUrgentHours: 2,
      uptimeTargetPercent: 99.5,
    })
  })
})

describe('what a reseller owes', () => {
  it('is its share of what it invoices, billed once from the seller’s books', async () => {
    const { id } = await seller.call(resellerApi.createReseller, {
      body: {
        name: 'Gulf Tills',
        ownerName: 'Rami',
        email: 'rami@gulftills.example.com',
        password: STAFF_PASSWORD,
      },
    })
    const reseller = await signInStaff(t, 'rami@gulftills.example.com')
    await reseller.call(customersApi.saveSellerBusiness, {
      body: { ...business, companyName: 'Gulf Tills', legalName: 'Gulf Tills LLC', trn: '100000000000023' },
    })
    await seller.call(resellerApi.setResellerShare, { params: { id }, body: { sharePercent: 60 } })
    const customer = await reseller.call(customersApi.createCustomer, {
      body: {
        companyName: 'Creek Café',
        ownerName: 'Mona',
        email: 'mona@creek.example.com',
        password: 'correct horse battery',
        language: 'en',
        branchName: 'Creek',
        emirate: 'DXB',
        venueType: 'cafe',
      },
    })
    await t.drainEvents()
    const params = { id: customer.id }
    await reseller.call(customersApi.setCustomerPlan, { params, body: { plan: 'start' } })
    // As if the free days ended yesterday, by the clock of the test.
    const yesterday = addDays(t.clock.now().toISOString().slice(0, 10), -1)
    await withSystem(t.app.services.db, (tx) =>
      sql`update operator.subscription set billed_through = ${yesterday} where company_id = ${customer.id}`.execute(
        tx,
      ),
    )
    await reseller.call(customersApi.billCustomer, { params })
    const detail = await reseller.call(customersApi.customer, { params })
    const net = detail.charges[0]?.netFils ?? 0
    expect(net).toBeGreaterThan(0)

    const owed = await reseller.call(resellerApi.resellerStatement, { params: { id } })
    expect(owed).toMatchObject({ sharePercent: 60, unbilledFils: Math.round(net * 0.6), invoices: [] })
    // Only the seller agrees shares and writes the invoices.
    await expect(
      reseller.call(resellerApi.setResellerShare, { params: { id }, body: { sharePercent: 1 } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(reseller.call(resellerApi.billReseller, { params: { id } })).rejects.toMatchObject({
      status: 403,
    })

    await seller.call(resellerApi.billReseller, { params: { id } })
    const billed = await seller.call(resellerApi.resellerStatement, { params: { id } })
    expect(billed.unbilledFils).toBe(0)
    expect(billed.invoices).toMatchObject([{ netFils: Math.round(net * 0.6), paidOn: null }])
    await expect(seller.call(resellerApi.billReseller, { params: { id } })).rejects.toMatchObject({
      code: 'nothing_owed',
    })
    const chargeId = billed.invoices[0]?.id ?? ''
    await seller.call(resellerApi.recordResellerPayment, {
      params: { id: chargeId },
      body: { method: 'bank_transfer', paidOn: t.clock.now().toISOString().slice(0, 10) },
    })
    expect(
      (await seller.call(resellerApi.resellerStatement, { params: { id } })).invoices[0]?.paidOn,
    ).not.toBeNull()
    await expect(
      reseller.call(resellerApi.resellerStatement, { params: { id: crypto.randomUUID() } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('the status page', () => {
  it('counts announced work apart from down time, and says the target', async () => {
    const start = new Date(t.clock.now())
    // Work announced for the quiet hours of tomorrow, in UAE time 05:00 to 06:00.
    const day = new Date(start.getTime() + 86_400_000).toISOString().slice(0, 10)
    await seller.call(customersApi.saveNotice, {
      params: { id: crypto.randomUUID() },
      body: {
        kind: 'maintenance',
        titleEn: 'Update',
        titleAr: 'تحديث',
        bodyEn: 'A short stop',
        bodyAr: 'توقف قصير',
        startsAt: `${day}T01:00:00Z`,
        endsAt: `${day}T02:00:00Z`,
      },
    })
    t.clock.set(`${day}T00:00:00Z`)
    // Watched from this midnight on, whatever was noted while the test server started.
    await withSystem(t.app.services.db, (tx) => sql`delete from upkeep.beat`.execute(tx))
    for (let minute = 0; minute < 180; minute++) {
      // Off for the hour of the announced work, and for ten minutes of the hour after it.
      const off = (minute >= 60 && minute < 120) || (minute >= 130 && minute < 140)
      if (!off) await beat(t.app.services)
      t.clock.advance({ minutes: 1 })
    }
    const seen = await t.anonymous().call(upkeepApi.uptime, {})
    expect(seen).toMatchObject({ plannedMinutes: 60, downMinutes: 10, percent: 91.66, targetPercent: 99.5 })
  })

  it('joins announced work that overlaps', () => {
    const at = (h: number) => new Date(Date.UTC(2027, 0, 1, h))
    expect(
      joinWindows([
        { from: at(5), to: at(7) },
        { from: at(4), to: at(6) },
      ]),
    ).toEqual([{ from: at(4), to: at(7) }])
  })
})
