import {
  customersApi,
  identityApi,
  orderingApi,
  peopleApi,
  purchasingApi,
  reservationsApi,
  stockApi,
  subscriptionApi,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { operatorOwner, type StaffClient, staffWith } from '../../../test/operator-fixture.ts'
import { markAsDemo } from '../identity/index.ts'

let t: TestApp
let before: TestCompany
let seller: StaffClient

beforeAll(async () => {
  t = await createTestApp()
  before = await t.company()
  await t.drainEvents()
  seller = await operatorOwner(t)
})
afterAll(() => t.close())

const signUp = async () => {
  const company = await t.company()
  await t.drainEvents()
  const menu = await seedMenu(t, company)
  const tables = await seedTables(t, company)
  const { user } = await company.owner.call(identityApi.me)
  return { ...company, menu, tables, email: user.email ?? '' }
}
type Venue = TestCompany & { menu: SeededMenu; tables: Record<string, string>; email: string }

const state = (c: TestCompany) => c.owner.call(subscriptionApi.accountState)
const mine = (c: TestCompany) => c.owner.call(subscriptionApi.subscription)
const open = (c: Venue, table: string) =>
  c.owner.call(orderingApi.openOrder, { body: { channel: 'waiter', tableIds: [c.tables[table] ?? ''] } })
const addPizza = (c: Venue, orderId: string) =>
  c.owner.call(orderingApi.addLines, {
    params: { id: orderId },
    body: {
      lines: [
        {
          menuItemId: c.menu.items.latte,
          qty: 1_000,
          options: [{ optionId: c.menu.options['Full fat'] ?? '' }],
        },
      ],
    },
  })
const supplier = (c: TestCompany) =>
  c.owner.call(purchasingApi.saveSupplier, {
    params: { id: crypto.randomUUID() },
    body: { name: `Fresh Farms ${crypto.randomUUID()}` },
  })
const today = () => t.clock.now().toISOString().slice(0, 10)
/** Time only moves forward here. A session does not outlive weeks, so the owner signs in again afterwards. */
const at = async (moment: string, company?: Venue) => {
  t.clock.set(moment)
  await sellerAgain()
  if (!company) return
  const login = await t.anonymous().call(identityApi.login, {
    body: { email: company.email, password: 'correct horse battery' },
  })
  if (login.next === 'done') company.owner.token = login.token
}
const on = (date: string, company?: Venue) => at(`${date}T08:00:00Z`, company)
/** Sessions end after a while, so sign the seller in again after moving the clock far. */
async function sellerAgain() {
  // A code works once, so wait for the next one.
  t.clock.advance({ seconds: 30 })
  const { operatorAuthApi } = await import('@mubinflow/contracts')
  const { totpCode } = await import('../../platform/crypto.ts')
  const result = await t.anonymous().call(operatorAuthApi.operatorLogin, {
    body: {
      email: seller.email,
      password: 'seller staff password',
      code: totpCode(seller.secret, t.clock.now()),
    },
  })
  if (result.next === 'done') seller.token = result.token
}

describe('a trial', () => {
  it('starts for companies that sign up once the installation sells, and has everything', async () => {
    const company = await signUp()
    const subscription = await mine(company)
    expect(subscription).toMatchObject({ status: 'trial', trialEndsOn: addDays(today(), 29), plan: null })
    expect(await state(company)).toMatchObject({ level: 'full', reason: 'trial', warnings: [] })
    expect((await state(company)).features).toContain('accounting')
    // Whoever was there before is not sold to, and not limited.
    expect(await mine(before)).toMatchObject({ status: null })
    await expect(supplier(before)).resolves.toBeDefined()
  })

  it('warns, then limits the office between services, then stops only new orders', async () => {
    const company = await signUp()
    const end = (await mine(company)).trialEndsOn as string
    await on(addDays(end, -2), company)
    expect((await state(company)).warnings).toEqual([{ code: 'trial_ends', on: addDays(end, 1) }])

    await on(addDays(end, 3), company)
    await expect(supplier(company)).resolves.toBeDefined()

    await on(addDays(end, 8), company)
    expect(await state(company)).toMatchObject({ level: 'limited', reason: 'trial_ended' })
    await expect(supplier(company)).rejects.toMatchObject({ code: 'account_limited' })
    await expect(company.owner.call(stockApi.list)).resolves.toBeDefined()
    const order = await open(company, 'T1')
    await addPizza(company, order.id)

    await on(addDays(end, 38), company)
    expect(await state(company)).toMatchObject({ level: 'stopped' })
    await expect(open(company, 'T2')).rejects.toMatchObject({ code: 'selling_stopped' })
    // The table that was open is served to the end.
    await addPizza(company, order.id)
    await expect(mine(company)).resolves.toMatchObject({ status: 'trial' })

    await company.owner.call(subscriptionApi.choosePlan, { body: { plan: 'complete' } })
    await expect(open(company, 'T2')).resolves.toBeDefined()
    await expect(supplier(company)).resolves.toBeDefined()
  })

  it('never limits a company made to show the product', async () => {
    const company = await signUp()
    await markAsDemo(t.app.services.db, [company.companyId])
    await on(addDays(today(), 100), company)
    expect(await state(company)).toMatchObject({ level: 'full' })
    await expect(supplier(company)).resolves.toBeDefined()
  })

  it('changes at closing time, not at midnight', async () => {
    const company = await signUp()
    const end = (await mine(company)).trialEndsOn as string
    // 02:00 in Dubai on the day the office would be limited: still the night before.
    await at(`${addDays(end, 7)}T22:00:00Z`, company)
    expect((await state(company)).level).toBe('full')
    await at(`${addDays(end, 8)}T02:00:00Z`, company)
    expect((await state(company)).level).toBe('limited')
  })
})

describe('plans', () => {
  it('keeps the price agreed, and refuses what the plan does not include, everywhere', async () => {
    const company = await signUp()
    await company.owner.call(subscriptionApi.choosePlan, { body: { plan: 'start' } })
    await seller.call(customersApi.savePlanPrice, {
      params: { code: 'start' },
      body: { monthlyFils: 25_000, yearlyFils: 250_000 },
    })
    expect((await mine(company)).price).toEqual([{ code: 'start', fils: 19_900 }])
    expect((await state(company)).features).toEqual(['stock', 'compliance'])
    await expect(supplier(company)).resolves.toBeDefined()
    await expect(company.owner.call(reservationsApi.day)).rejects.toMatchObject({
      code: 'not_in_plan',
      details: { feature: 'reservations' },
    })
    await expect(
      t.anonymous().call(reservationsApi.venue, { params: { branchId: company.branchId } }),
    ).rejects.toMatchObject({ code: 'not_in_plan' })
    // A page that names no branch in its address follows the plan too.
    const opening = crypto.randomUUID()
    await t.as(company, (ctx) =>
      ctx.tx
        .insertInto('people.opening')
        .values({
          id: opening,
          companyId: ctx.companyId,
          branchId: company.branchId,
          title: 'Waiter',
          job: 'waiter',
          about: '',
          open: true,
        })
        .execute(),
    )
    await expect(t.anonymous().call(peopleApi.jobPage, { params: { id: opening } })).rejects.toMatchObject({
      code: 'not_in_plan',
    })
    // Selling, and what the law asks, are in every plan.
    await expect(open(company, 'T1')).resolves.toBeDefined()

    await company.owner.call(subscriptionApi.choosePlan, {
      body: { plan: 'restaurant', addons: ['nightlife', 'nightlife'], period: 'year' },
    })
    expect(await mine(company)).toMatchObject({
      plan: 'restaurant',
      addons: ['nightlife'],
      price: [
        { code: 'restaurant', fils: 449_000 },
        { code: 'nightlife', fils: 499_000 },
      ],
    })
    await expect(company.owner.call(reservationsApi.day)).resolves.toBeDefined()
    // Delivery is part of Complete, so it is not charged twice.
    await company.owner.call(subscriptionApi.choosePlan, { body: { plan: 'complete', addons: ['delivery'] } })
    expect((await mine(company)).addons).toEqual([])
  })

  it('lets only the owner of the company see and change it', async () => {
    const company = await signUp()
    const manager = await t.person(company, 'manager')
    await expect(manager.call(subscriptionApi.subscription)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(manager.call(subscriptionApi.choosePlan, { body: { plan: 'start' } })).rejects.toMatchObject(
      {
        code: 'forbidden',
      },
    )
    await expect(manager.call(subscriptionApi.accountState)).resolves.toMatchObject({ level: 'full' })
  })
})

describe('a pause for the season', () => {
  it('stops new orders from its first day and ends the moment the owner says', async () => {
    const company = await signUp()
    const from = addDays(today(), 1)
    const pause = (a: string, b: string) =>
      company.owner.call(subscriptionApi.pauseSubscription, { body: { from: a, until: b } })
    await expect(pause(from, addDays(from, 30))).rejects.toMatchObject({ code: 'pause_needs_plan' })
    await company.owner.call(subscriptionApi.choosePlan, { body: { plan: 'restaurant' } })
    await expect(pause(today(), addDays(from, 30))).rejects.toMatchObject({ code: 'pause_too_soon' })
    await expect(pause(from, addDays(from, 150))).rejects.toMatchObject({ code: 'pause_too_long' })
    const order = await open(company, 'T1')
    await pause(from, addDays(from, 59))
    await expect(pause(from, from)).rejects.toMatchObject({ code: 'already_paused' })
    expect((await state(company)).warnings).toEqual([{ code: 'pause_starts', on: from }])

    await on(addDays(from, 10), company)
    expect((await state(company)).level).toBe('paused')
    await expect(open(company, 'T2')).rejects.toMatchObject({ code: 'selling_stopped' })
    await addPizza(company, order.id)
    await company.owner.call(subscriptionApi.resumeSubscription)
    await expect(open(company, 'T2')).resolves.toBeDefined()
    // Ten days of the sixty were used.
    expect((await mine(company)).pauseDaysLeft).toBe(110)
  })

  it('keeps one of two pauses asked for at the same moment', async () => {
    const company = await signUp()
    await company.owner.call(subscriptionApi.choosePlan, { body: { plan: 'start' } })
    const from = addDays(today(), 5)
    const results = await Promise.allSettled(
      [1, 2].map(() =>
        company.owner.call(subscriptionApi.pauseSubscription, { body: { from, until: addDays(from, 9) } }),
      ),
    )
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect((await mine(company)).pauseDaysLeft).toBe(110)
  })
})

describe('the console', () => {
  it('signs a customer up, shows them with what needs attention, and notes who changed what', async () => {
    const { id } = await seller.call(customersApi.createCustomer, {
      body: {
        companyName: 'Harbour Grill',
        ownerName: 'Maha',
        email: 'maha@harbour.example.com',
        password: 'a first password',
        branchName: 'Harbour',
        emirate: 'AUH',
        venueType: 'restaurant',
      },
    })
    await t.drainEvents()
    const login = await t.anonymous().call(identityApi.login, {
      body: { email: 'maha@harbour.example.com', password: 'a first password' },
    })
    expect(login.next).toBe('done')

    t.clock.advance({ minutes: 1 })
    await seller.call(customersApi.setCustomerTrial, {
      params: { id },
      body: { endsOn: addDays(today(), 3) },
    })
    const list = await seller.call(customersApi.listCustomers)
    expect(list.find((c) => c.id === id)).toMatchObject({
      name: 'Harbour Grill',
      status: 'trial',
      branches: 1,
      problems: [{ code: 'trial_ending', branchName: null }],
    })
    // The ones that need attention stand first.
    expect(list[0]?.problems.length).toBeGreaterThan(0)

    t.clock.advance({ minutes: 1 })
    await seller.call(customersApi.setCustomerPlan, { params: { id }, body: { plan: 'start' } })
    const detail = await seller.call(customersApi.customer, { params: { id } })
    expect(detail).toMatchObject({ ownerEmail: 'maha@harbour.example.com', plan: 'start', status: 'active' })
    expect(detail.venues).toMatchObject([{ name: 'Harbour', server: null }])
    expect(detail.history.map((h) => h.action)).toEqual(['plan_set', 'trial_set', 'customer_created'])
  })

  it('gives notice before an account is stopped', async () => {
    const company = await signUp()
    const id = company.companyId
    await seller.call(customersApi.setCustomerPlan, { params: { id }, body: { plan: 'restaurant' } })
    const suspend = (from: string) =>
      seller.call(customersApi.suspendCustomer, {
        params: { id },
        body: { from, reason: 'Unpaid since autumn' },
      })
    await expect(suspend(addDays(today(), 3))).rejects.toMatchObject({ code: 'short_notice' })
    await suspend(addDays(today(), 14))
    expect((await state(company)).warnings).toEqual([{ code: 'suspension', on: addDays(today(), 14) }])
    await expect(open(company, 'T1')).resolves.toBeDefined()
    await on(addDays(today(), 14), company)
    await expect(open(company, 'T2')).rejects.toMatchObject({ code: 'selling_stopped' })
    await seller.call(customersApi.unsuspendCustomer, { params: { id } })
    await expect(open(company, 'T2')).resolves.toBeDefined()
  })

  it('lets support look but not change, and sales not change prices', async () => {
    await sellerAgain()
    const company = await signUp()
    const id = company.companyId
    const support = await staffWith(t, seller, 'support')
    const sales = await staffWith(t, seller, 'sales')
    await expect(support.call(customersApi.customer, { params: { id } })).resolves.toMatchObject({ id })
    await expect(
      support.call(customersApi.setCustomerPlan, { params: { id }, body: { plan: 'start' } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      sales.call(customersApi.savePlanPrice, {
        params: { code: 'start' },
        body: { monthlyFils: 1, yearlyFils: 1 },
      }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      sales.call(customersApi.setCustomerPlan, { params: { id }, body: { plan: 'start' } }),
    ).resolves.toEqual({ ok: true })
  })

  it('never shows one company the subscription of another', async () => {
    const [a, b] = [await signUp(), await signUp()]
    await a.owner.call(subscriptionApi.choosePlan, { body: { plan: 'start' } })
    expect((await mine(b)).status).toBe('trial')
    const seen = await t.as(b, (ctx) =>
      ctx.tx.selectFrom('operator.subscription').select('companyId').execute(),
    )
    expect(seen.map((s) => s.companyId)).toEqual([b.companyId])
  })
})
