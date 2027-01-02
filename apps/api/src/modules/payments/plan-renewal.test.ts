import { guestsApi, inboxApi, ledgerApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { listSubscriptions } from '../guests/application/subscriptions.ts'
import { askForPlanMonths } from './application/plan-renewal.ts'

// A plan month that is due is asked for by itself, reminded twice, and waits when it stays unpaid (7.12.13).

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const id = () => crypto.randomUUID()
const at = (day: string) => t.clock.set(`${day}T06:00:00Z`)

async function club(send = true) {
  at('2027-01-01')
  const company = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(inboxApi.saveAccount, {
    params: { branchId: company.branchId },
    body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
  })
  await company.owner.call(guestsApi.saveRenewalRules, { body: { send, graceDays: 5 } })
  const manager = await t.person(company, 'manager', { pin: '246810' })
  await manager.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
  const planId = id()
  await manager.call(guestsApi.saveMealPlan, {
    params: { id: planId },
    body: { name: '20 lattes a month', priceFils: 30_000, uses: 20, menuItemIds: [menu.items.latte] },
  })
  const guest = await company.owner.call(guestsApi.create, {
    body: { name: 'Layla', phones: ['0501230009'] },
  })
  const sold = await manager.call(paymentsApi.subscribe, {
    body: { paymentId: id(), planId, guestId: guest.id, method: 'cash' },
  })
  // Read without a session: weeks pass in these tests, and a sign-in does not last them.
  const one = async () => {
    const [row] = await t.as(company, (ctx) => listSubscriptions(ctx))
    return row as NonNullable<typeof row>
  }
  const run = (day: string) => {
    at(day)
    return t.as(company, (ctx) => askForPlanMonths(ctx))
  }
  return { company, manager, sold, one, run, token: (await one()).token }
}

const balances = async (company: TestCompany) => {
  // Back to the day the owner signed in, so that their sign-in still holds.
  at('2027-01-01')
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-03-31' },
  })
  return trialBalance
}
const page = (token: string, payment?: string) =>
  t.anonymous().call(paymentsApi.publicPlanDue, { params: { token }, query: payment ? { payment } : {} })
const startPaying = async (token: string) =>
  (await t.anonymous().call(paymentsApi.publicPlanPay, { params: { token }, body: { language: 'en' } }))
    .payUrl

describe('a plan month that is due', () => {
  it('is asked for three times and no more, then waits until the guest pays on their own page', async () => {
    const c = await club()
    await c.run('2027-01-27')
    expect((await c.one()).reminded).toBe(0)
    for (const [day, sent] of [
      ['2027-01-28', 1],
      ['2027-01-28', 1],
      ['2027-01-30', 1],
      ['2027-01-31', 2],
      ['2027-02-03', 3],
      ['2027-02-05', 3],
    ] as const) {
      await c.run(day)
      expect([day, (await c.one()).reminded]).toEqual([day, sent])
    }
    expect((await c.one()).unpaidSince).toBeFalsy()
    await c.run('2027-02-06')
    expect(await c.one()).toMatchObject({ status: 'paused', unpaidSince: '2027-02-06', due: true })
    // The guest cannot take it up again without paying, and it was not one of their pauses.
    await expect(
      t
        .anonymous()
        .call(guestsApi.changeSubscription, { params: { token: c.token }, body: { action: 'resume' } }),
    ).rejects.toMatchObject({ code: 'subscription_unpaid' })

    expect(await page(c.token)).toMatchObject({ due: true, online: true, priceFils: 30_000 })
    const url = await startPaying(c.token)
    expect(await startPaying(c.token)).toBe(url)
    const back = await payOnline(t, url)
    expect(await page(c.token, new URL(back).searchParams.get('payment') ?? '')).toMatchObject({
      due: false,
      confirming: false,
    })
    expect(await c.one()).toMatchObject({ status: 'active', periodEnd: '2027-03-05', usesLeft: 20 })
    await t.drainEvents()
    const trialBalance = await balances(c.company)
    expect(trialBalance.find((a) => a.name === 'Gift cards not yet used')?.creditFils).toBe(60_000)
  })

  it('goes back by itself when it was paid at the till while the guest was paying', async () => {
    const c = await club()
    at('2027-01-29')
    const url = await startPaying(c.token)
    await c.manager.call(paymentsApi.renewSubscription, {
      params: { id: c.sold.subscriptionId },
      body: { paymentId: id(), method: 'cash' },
    })
    const back = await payOnline(t, url)
    expect(await page(c.token, new URL(back).searchParams.get('payment') ?? '')).toMatchObject({
      returned: true,
    })
    expect(await c.one()).toMatchObject({ periodEnd: '2027-02-28' })
    await t.drainEvents()
    const trialBalance = await balances(c.company)
    const owed = trialBalance.find((a) => a.name === 'Gift cards not yet used')
    expect((owed?.creditFils ?? 0) - (owed?.debitFils ?? 0)).toBe(60_000)
    expect(trialBalance.find((a) => a.name === 'Online payments on the way to the bank')).toBeUndefined()
  })

  it('says nothing and stops nothing where the venue has not asked for it', async () => {
    const c = await club(false)
    await c.run('2027-02-10')
    expect(await c.one()).toMatchObject({ status: 'active', reminded: 0, unpaidSince: null })
  })
})
