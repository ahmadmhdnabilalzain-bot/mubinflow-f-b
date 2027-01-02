import {
  customersApi,
  identityApi,
  operatorStaffApi,
  resellerApi,
  subscriptionApi,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import {
  operatorOwner,
  STAFF_PASSWORD,
  type StaffClient,
  signInStaff,
} from '../../../test/operator-fixture.ts'

let t: TestApp
let seller: StaffClient
let reseller: StaffClient
let resellerId: string
let direct: TestCompany
let theirs: string

const business = (companyName: string, trn: string) => ({
  companyName,
  legalName: `${companyName} LLC`,
  trn,
  address: 'Office 1, Dubai',
  emirate: 'DXB' as const,
  trialDays: 30,
  pausePercent: 25,
  supportPhone: companyName === 'Gulf Tills' ? '+971 50 111 1111' : '+971 4 000 0000',
})
const newCustomer = (email: string) => ({
  companyName: 'Creek Café',
  ownerName: 'Mona',
  email,
  password: 'correct horse battery',
  language: 'en' as const,
  branchName: 'Creek',
  emirate: 'DXB' as const,
  venueType: 'cafe' as const,
})

beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
  await seller.call(customersApi.saveSellerBusiness, { body: business('MubinFlow', '100123456700003') })
  direct = await t.company()
  await t.drainEvents()
  ;({ id: resellerId } = await seller.call(resellerApi.createReseller, {
    body: {
      name: 'Gulf Tills',
      ownerName: 'Rami',
      email: 'rami@gulftills.example.com',
      password: STAFF_PASSWORD,
    },
  }))
  reseller = await signInStaff(t, 'rami@gulftills.example.com')
  theirs = (await reseller.call(customersApi.createCustomer, { body: newCustomer('mona@creek.example.com') }))
    .id
  await t.drainEvents()
})
afterAll(() => t.close())

const mona = async () => {
  const login = await t.anonymous().call(identityApi.login, {
    body: { email: 'mona@creek.example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  const { Client } = await import('../../../test/harness.ts')
  const client = new Client(t.app, { token: login.token })
  client.branchId = (await client.call(identityApi.me)).branches[0]?.id
  return client
}

describe('a reseller', () => {
  it('sees and touches its own customers only', async () => {
    expect(await reseller.call(operatorStaffApi.operatorMe)).toMatchObject({ resellerName: 'Gulf Tills' })
    expect((await reseller.call(customersApi.listCustomers)).map((c) => c.id)).toEqual([theirs])
    expect((await seller.call(customersApi.listCustomers)).find((c) => c.id === theirs)).toMatchObject({
      resellerName: 'Gulf Tills',
    })
    const params = { id: direct.companyId }
    const attempts = [
      () => reseller.call(customersApi.customer, { params }),
      () => reseller.call(customersApi.setCustomerPlan, { params, body: { plan: 'start' } }),
      () => reseller.call(customersApi.setCustomerTrial, { params, body: { endsOn: '2027-03-01' } }),
      () =>
        reseller.call(customersApi.suspendCustomer, {
          params,
          body: { from: '2027-03-01', reason: 'not theirs' },
        }),
      () => reseller.call(customersApi.unsuspendCustomer, { params }),
      () => reseller.call(customersApi.billCustomer, { params }),
      () => reseller.call(customersApi.enterAccount, { params }),
      () =>
        reseller.call(customersApi.recordPayment, {
          params: { id: crypto.randomUUID() },
          body: { customerId: direct.companyId, paidOn: '2027-01-01', method: 'cash' },
        }),
      () =>
        reseller.call(customersApi.cancelCharge, {
          params: { id: crypto.randomUUID() },
          body: { customerId: direct.companyId, reason: 'none of theirs' },
        }),
      () =>
        reseller.call(customersApi.issueLicence, {
          body: {
            installationId: direct.companyId,
            branchId: direct.branchId,
            plan: 'complete',
            validUntil: '2028-01-01',
          },
        }),
    ]
    for (const attempt of attempts) await expect(attempt()).rejects.toMatchObject({ status: 404 })
  })

  it('cannot do what only the seller does, or reach the seller’s people', async () => {
    const attempts = [
      () => reseller.call(resellerApi.listResellers),
      () =>
        reseller.call(resellerApi.createReseller, {
          body: { name: 'X', ownerName: 'X', email: 'x@y.example.com', password: STAFF_PASSWORD },
        }),
      () => reseller.call(resellerApi.endReseller, { params: { id: resellerId } }),
      () =>
        reseller.call(customersApi.saveNotice, {
          params: { id: crypto.randomUUID() },
          body: {
            kind: 'info',
            titleEn: 'Hello',
            titleAr: 'مرحبا',
            bodyEn: 'Hello all',
            bodyAr: 'مرحبا بكم',
            startsAt: t.clock.now().toISOString(),
          },
        }),
    ]
    for (const attempt of attempts) await expect(attempt()).rejects.toMatchObject({ status: 403 })
    const people = await reseller.call(operatorStaffApi.listStaff)
    expect(people.map((p) => p.email)).toEqual(['rami@gulftills.example.com'])
    await expect(
      reseller.call(operatorStaffApi.updateStaff, {
        params: { id: seller.staffId },
        body: { name: 'Taken', email: seller.email, role: 'owner', password: STAFF_PASSWORD },
      }),
    ).rejects.toMatchObject({ status: 404 })
    expect((await seller.call(operatorStaffApi.listStaff)).map((p) => p.email)).toEqual([seller.email])
  })

  it('sells at its own prices, answers for support, and invoices from its own books', async () => {
    await reseller.call(customersApi.savePlanPrice, {
      params: { code: 'start' },
      body: { monthlyFils: 25_000, yearlyFils: 250_000 },
    })
    const listed = (await seller.call(customersApi.operatorPlans)).find((p) => p.code === 'start')
    expect(listed?.monthlyFils).toBe(19_900)
    await expect(reseller.call(customersApi.billCustomer, { params: { id: theirs } })).rejects.toMatchObject({
      code: 'no_seller',
    })
    await reseller.call(customersApi.saveSellerBusiness, { body: business('Gulf Tills', '100765432100003') })
    await t.drainEvents()
    // The trial and pause rules stay the seller's.
    await reseller.call(customersApi.saveSellerBusiness, {
      body: { ...business('Gulf Tills', '100765432100003'), trialDays: 90, pausePercent: 0 },
    })
    expect(await seller.call(customersApi.sellerBusiness)).toMatchObject({ trialDays: 30, pausePercent: 25 })
    // Its own company is nobody's customer.
    expect((await seller.call(customersApi.listCustomers)).map((c) => c.name)).not.toContain('Gulf Tills')

    const owner = await mona()
    await owner.call(subscriptionApi.choosePlan, { body: { plan: 'start' } })
    const mine = await owner.call(subscriptionApi.subscription)
    expect(mine.price).toEqual([{ code: 'start', fils: 25_000 }])
    expect(mine.support).toMatchObject({ name: 'Gulf Tills', phone: '+971 50 111 1111' })

    t.clock.advance({ days: 31 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    const again = await mona()
    const charge = (await again.call(subscriptionApi.subscription)).charges[0]
    expect(charge).toMatchObject({
      netFils: 25_000,
      totalFils: 26_250,
      dueOn: addDays(charge?.issuedOn ?? '', 14),
    })
    const document = await again.call(subscriptionApi.chargeInvoice, { params: { id: charge?.id ?? '' } })
    expect(document.seller).toMatchObject({ legalName: 'Gulf Tills LLC', trn: '100765432100003' })
  })

  it('ends: its people are out, and its customers stay with the seller', async () => {
    t.clock.advance({ seconds: 60 })
    const { operatorAuthApi } = await import('@mubinflow/contracts')
    const { totpCode } = await import('../../platform/crypto.ts')
    const session = await t.anonymous().call(operatorAuthApi.operatorLogin, {
      body: { email: seller.email, password: STAFF_PASSWORD, code: totpCode(seller.secret, t.clock.now()) },
    })
    if (session.next === 'done') seller.token = session.token
    await seller.call(resellerApi.endReseller, { params: { id: resellerId } })
    await expect(reseller.call(customersApi.listCustomers)).rejects.toMatchObject({ status: 401 })
    expect((await seller.call(customersApi.listCustomers)).find((c) => c.id === theirs)).toMatchObject({
      resellerName: null,
    })
  })
})
