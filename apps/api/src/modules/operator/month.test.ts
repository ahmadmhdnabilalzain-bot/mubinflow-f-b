import {
  customersApi,
  identityApi,
  leavingApi,
  operatorAuthApi,
  subscriptionApi,
  supportAccessApi,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { operatorOwner, STAFF_PASSWORD, type StaffClient } from '../../../test/operator-fixture.ts'
import { totpCode } from '../../platform/crypto.ts'

/** What a month as the seller showed to be missing: docs/build/reports/operator-play.md. */
let t: TestApp
let seller: StaffClient

type Venue = TestCompany & { email: string }

const today = () => t.clock.now().toISOString().slice(0, 10)

const signUp = async (): Promise<Venue> => {
  const company = await t.company()
  await t.drainEvents()
  const { user } = await company.owner.call(identityApi.me)
  return { ...company, email: user.email ?? '' }
}

/** Sessions do not outlive weeks, so both sides sign in again after the clock has moved. */
const on = async (date: string, ...venues: Venue[]) => {
  t.clock.set(`${date}T08:00:00Z`)
  await t.app.worker.runDueSchedules()
  await t.drainEvents()
  t.clock.advance({ seconds: 30 })
  const staff = await t.anonymous().call(operatorAuthApi.operatorLogin, {
    body: { email: seller.email, password: STAFF_PASSWORD, code: totpCode(seller.secret, t.clock.now()) },
  })
  if (staff.next === 'done') seller.token = staff.token
  for (const venue of venues) {
    const login = await t.anonymous().call(identityApi.login, {
      body: { email: venue.email, password: 'correct horse battery' },
    })
    if (login.next === 'done') venue.owner.token = login.token
  }
}

const row = async (venue: Venue) => {
  const found = (await seller.call(customersApi.listCustomers)).find((c) => c.id === venue.companyId)
  if (!found) throw new Error('The seller does not see this customer')
  return found
}
const codes = async (venue: Venue) => (await row(venue)).problems.map((p) => p.code)

beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
  await seller.call(customersApi.saveSellerBusiness, {
    body: {
      companyName: 'MubinFlow',
      legalName: 'MubinFlow LLC',
      trn: '100123456700003',
      address: 'Office 1, Dubai',
      emirate: 'DXB',
      trialDays: 30,
      pausePercent: 25,
    },
  })
  await t.drainEvents()
})
afterAll(() => t.close())

describe('the seller’s month', () => {
  it('shows who has asked support in, and why, until the access ends', async () => {
    const venue = await signUp()
    const grant = await venue.owner.call(supportAccessApi.allowSupport, {
      body: { hours: 24, reason: 'The kitchen printer stopped' },
    })
    expect(await codes(venue)).toContain('help_asked')
    const detail = await seller.call(customersApi.customer, { params: { id: venue.companyId } })
    expect(detail.supportReason).toBe('The kitchen printer stopped')
    await venue.owner.call(supportAccessApi.endSupport, { params: { id: grant.id } })
    expect(await codes(venue)).not.toContain('help_asked')
  })

  it('shows who is leaving and on which day, and afterwards that the account is closed', async () => {
    const venue = await signUp()
    await venue.owner.call(subscriptionApi.choosePlan, { body: { plan: 'start' } })
    const closeOn = addDays(today(), 20)
    await venue.owner.call(leavingApi.leave, { body: { closeOn, reason: 'Closing the shop' } })
    // Their own data is theirs to take before the day.
    const download = await t.app.http.inject({
      method: 'GET',
      url: '/api/operator/export',
      headers: { authorization: `Bearer ${venue.owner.token}` },
    })
    expect(download.statusCode).toBe(200)
    expect(download.rawPayload.subarray(0, 2).toString()).toBe('PK')
    expect(await row(venue)).toMatchObject({ closingOn: closeOn, closedOn: null })
    expect(await codes(venue)).toContain('leaving')

    await on(addDays(closeOn, 1))
    expect(await row(venue)).toMatchObject({ closedOn: expect.any(String), problems: [] })
  })

  it('tells a late payment apart from an ending trial', async () => {
    const venue = await signUp()
    const trialEnd = (await venue.owner.call(subscriptionApi.subscription)).trialEndsOn as string
    await venue.owner.call(subscriptionApi.choosePlan, { body: { plan: 'start' } })
    await on(addDays(trialEnd, 1))
    await on(addDays(trialEnd, 5))
    const owed = (await seller.call(customersApi.openCharges)).find((c) => c.customerId === venue.companyId)
    const due = owed?.dueOn as string

    await on(addDays(due, 2))
    expect(await codes(venue)).toEqual(['payment_late'])
    await on(addDays(due, 16))
    expect(await codes(venue)).toEqual(['payment_late', 'account_limited'])
  })
  it('counts who has read a changed rule', async () => {
    const venues = [await signUp(), await signUp()]
    const id = crypto.randomUUID()
    await seller.call(customersApi.saveRule, {
      params: { id },
      body: {
        titleEn: 'Calories on menus',
        titleAr: 'السعرات في القوائم',
        bodyEn: 'Show the calories of every dish.',
        bodyAr: 'اعرض سعرات كل طبق.',
        sourceUrl: 'https://example.com/circular',
        sourceDate: today(),
        startsOn: addDays(today(), 60),
        emirates: ['DXB'],
        venueTypes: [],
        areas: ['food_safety'],
      },
    })
    const readBy = async () => (await seller.call(customersApi.rules)).find((r) => r.id === id)?.readBy
    expect(await readBy()).toBe(0)
    for (const venue of venues) {
      expect((await venue.owner.call(subscriptionApi.rulesForMe)).map((r) => r.id)).toContain(id)
    }
    const [first] = venues as [Venue, Venue]
    await first.owner.call(subscriptionApi.confirmRule, {
      params: { id },
      body: { branchId: first.branchId },
    })
    expect(await readBy()).toBe(1)
  })
})
