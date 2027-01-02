import {
  customersApi,
  familyApi,
  floorApi,
  guestOrderingApi,
  guestsApi,
  identityApi,
  operatorAuthApi,
  orderingApi,
  peopleApi,
  reservationsApi,
  returnsApi,
  subscriptionApi,
  supportAccessApi,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedTables } from '../../../test/floor-fixture.ts'
import { Client, createTestApp, type TestApp } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { operatorOwner, STAFF_PASSWORD, type StaffClient, staffWith } from '../../../test/operator-fixture.ts'
import { giveTrn } from '../../../test/payments-fixture.ts'
import { sell } from '../../../test/two-servers.ts'
import { totpCode } from '../../platform/crypto.ts'
import { openOrder } from '../ordering/index.ts'

// The ways around paying, and around what support is allowed to see, each closed.

let t: TestApp
let seller: StaffClient

beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
  await seller.call(customersApi.saveSellerBusiness, {
    body: {
      companyName: 'MubinFlow',
      legalName: 'MubinFlow Systems LLC',
      trn: '100123456700003',
      address: 'Office 12, Business Bay',
      emirate: 'DXB',
      trialDays: 30,
      pausePercent: 25,
    },
  })
})
afterAll(() => t.close())

const today = () => t.clock.now().toISOString().slice(0, 10)

async function signUp() {
  const company = await t.company()
  await giveTrn(company)
  await t.drainEvents()
  const menu = await seedMenu(t, company)
  const tables = await seedTables(t, company)
  const me = await company.owner.call(identityApi.me)
  return { ...company, menu, tables, email: me.user.email ?? '' }
}
type Venue = Awaited<ReturnType<typeof signUp>>

/** Moves time forward and signs everybody in again. */
async function to(date: string, company: Venue) {
  t.clock.set(`${date}T08:00:00Z`)
  const staff = await t.anonymous().call(operatorAuthApi.operatorLogin, {
    body: { email: seller.email, password: STAFF_PASSWORD, code: totpCode(seller.secret, t.clock.now()) },
  })
  if (staff.next === 'done') seller.token = staff.token
  const owner = await t
    .anonymous()
    .call(identityApi.login, { body: { email: company.email, password: 'correct horse battery' } })
  if (owner.next === 'done') company.owner.token = owner.token
}

/** A paying customer whose first invoice is written today. */
async function paying(plan: 'start' | 'complete' = 'start') {
  const company = await signUp()
  await company.owner.call(subscriptionApi.choosePlan, { body: { plan } })
  const trialEnds = addDays(today(), 29)
  await to(addDays(trialEnds, 1), company)
  await bill(company)
  return company
}
const bill = (company: Venue) => seller.call(customersApi.billCustomer, { params: { id: company.companyId } })
const charges = async (company: Venue) => (await company.owner.call(subscriptionApi.subscription)).charges
/** The day after the period of the latest invoice. */
const renewal = async (company: Venue) => addDays((await charges(company))[0]?.periodEnd ?? '', 1)

describe('paying less than is owed', () => {
  it('gets nothing from a pause ended the same morning, and gives back the days really paused', async () => {
    const company = await paying()
    await to(addDays(await renewal(company), -1), company)
    const from = addDays(today(), 1)
    await company.owner.call(subscriptionApi.pauseSubscription, { body: { from, until: addDays(from, 40) } })
    await to(from, company)
    await bill(company)
    expect((await charges(company))[0]?.netFils).toBe(19_900)
    await company.owner.call(subscriptionApi.resumeSubscription)
    await to(await renewal(company), company)
    await bill(company)
    expect((await charges(company))[0]?.netFils).toBe(19_900)

    // Ten days really paused come off the next invoice at three quarters of their price, once.
    const start = addDays(today(), 1)
    await company.owner.call(subscriptionApi.pauseSubscription, {
      body: { from: start, until: addDays(start, 9) },
    })
    await to(await renewal(company), company)
    const period = (await charges(company))[0]
    await bill(company)
    const after = (await charges(company))[0]
    const days =
      Math.round((Date.parse(after?.periodEnd ?? '') - Date.parse(after?.periodStart ?? '')) / 86_400_000) + 1
    expect(period?.netFils).toBe(19_900)
    expect(after?.netFils).toBe(19_900 - Math.round((19_900 * 10 * 75) / (days * 100)))
    await to(await renewal(company), company)
    await bill(company)
    expect((await charges(company))[0]?.netFils).toBe(19_900)
  })

  it('settles a change of plan by the day on the next invoice, up and down', async () => {
    const company = await paying()
    await company.owner.call(subscriptionApi.choosePlan, { body: { plan: 'complete' } })
    await company.owner.call(subscriptionApi.choosePlan, { body: { plan: 'start' } })
    await to(await renewal(company), company)
    await bill(company)
    // Up and down the same day: nothing is owed for it.
    expect((await charges(company))[0]?.netFils).toBe(19_900)
    await company.owner.call(subscriptionApi.choosePlan, { body: { plan: 'complete' } })
    await to(await renewal(company), company)
    await bill(company)
    // The whole higher price for the new month, plus the difference for the rest of the one already invoiced.
    expect((await charges(company))[0]?.netFils).toBeGreaterThan(89_900 + 60_000)
  })

  it('does not bill the weeks an account was stopped', async () => {
    const company = await paying()
    const id = company.companyId
    await seller.call(customersApi.suspendCustomer, {
      params: { id },
      body: { from: addDays(today(), 14), reason: 'Unpaid' },
    })
    await to(addDays(today(), 100), company)
    await seller.call(customersApi.unsuspendCustomer, { params: { id } })
    await bill(company)
    await bill(company)
    const written = await charges(company)
    expect(written).toHaveLength(2)
    expect(written[0]?.periodStart).toBe(today())
  })

  it('charges a branch that sold and was then marked closed, and lets a closed one open no order', async () => {
    const company = await paying()
    await to(addDays(await renewal(company), -2), company)
    await sell(t, company, 5_000)
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('identity.branch')
        .set({ status: 'closed' })
        .where('id', '=', company.branchId)
        .execute(),
    )
    await expect(
      company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } }),
    ).rejects.toMatchObject({ code: 'selling_stopped' })
    // It sold this month, so this month is charged; the next one, without sales, is not.
    await to(await renewal(company), company)
    await bill(company)
    expect((await charges(company))[0]?.netFils).toBe(19_900)
    await to(addDays(await renewal(company), 35), company)
    await bill(company)
    expect(await charges(company)).toHaveLength(2)
  })

  it('opens no order by seating somebody on a stopped account', async () => {
    const company = await signUp()
    await to(addDays(today(), 70), company)
    await company.owner.call(reservationsApi.walkIn, {
      body: { name: 'Walk in', partySize: 2, tableIds: [company.tables.T1] },
    })
    await t.drainEvents()
    const orders = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('ordering.guestOrder').select('id').execute(),
    )
    expect(orders).toEqual([])
  })
})

describe('every way of opening an order', () => {
  it('is refused on a stopped account, while what is open is served and moved', async () => {
    const company = await signUp()
    const order = await company.owner.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [company.tables.T1] },
    })
    const full = await company.owner.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: company.menu.items.latte, qty: 1_000 }] },
    })
    await to(addDays(today(), 70), company)
    // Asked where the order begins, so a tab, a delivery app or whatever comes later is covered too.
    for (const channel of ['counter', 'aggregator', 'phone'] as const) {
      await expect(
        t.as(company, (ctx) => openOrder(ctx.inBranch(company.branchId), { channel })),
      ).rejects.toMatchObject({ code: 'selling_stopped' })
    }
    await company.owner.call(orderingApi.moveLines, {
      params: { id: order.id },
      body: { lineIds: full.lines.map((l) => l.id), toTableId: company.tables.T2 },
    })
  })
})

describe('what support cannot reach', () => {
  it('refuses the codes guests order with, a guest’s export, the activity log and people’s papers', async () => {
    const company = await signUp()
    const guest = await company.owner.call(guestsApi.create, { body: { name: 'Layla', phones: [] } })
    const file = await t.as(company, async (ctx) => {
      const id = ctx.newId()
      await ctx.services.files.write(id, Buffer.from('a scan'))
      await ctx.tx
        .insertInto('platform.file')
        .values({
          id,
          companyId: ctx.companyId,
          mime: 'application/pdf',
          size: 6,
          origin: 'document',
          isPublic: false,
          permission: 'people.view_staff',
        })
        .execute()
      return id
    })
    const support = await staffWith(t, seller, 'support')
    await company.owner.call(supportAccessApi.allowSupport, { body: { hours: 1 } })
    const session = await support.call(customersApi.enterAccount, { params: { id: company.companyId } })
    const inside = new Client(t.app, { token: session.token, branchId: company.branchId })
    await expect(inside.call(floorApi.qrCards)).rejects.toMatchObject({ status: 403 })
    await expect(inside.call(guestOrderingApi.getSettings)).rejects.toMatchObject({ status: 403 })
    await expect(inside.call(guestsApi.privacyExport, { params: { id: guest.id } })).rejects.toMatchObject({
      status: 403,
    })
    await expect(inside.call(identityApi.listAudit, { query: {} })).rejects.toMatchObject({ status: 403 })
    // Allergies and children's names.
    await expect(inside.call(reservationsApi.briefing)).rejects.toMatchObject({ status: 403 })
    await expect(inside.call(familyApi.children, { params: { id: guest.id } })).rejects.toMatchObject({
      status: 403,
    })
    await expect(inside.call(returnsApi.book, { query: { month: '2027-01' } })).rejects.toMatchObject({
      status: 403,
    })
    await expect(inside.call(peopleApi.listStaff)).resolves.toBeDefined()
    const opened = await t.app.http.inject({
      method: 'GET',
      url: `/api/files/${file}`,
      headers: { authorization: `Bearer ${session.token}` },
    })
    expect(opened.statusCode).toBe(404)
  })
})
