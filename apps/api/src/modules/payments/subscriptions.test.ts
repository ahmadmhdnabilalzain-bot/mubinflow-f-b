import { guestsApi, ledgerApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { unzip } from '../../../test/wallet-zip.ts'

// A coffee or meal plan: a month at a time, each month a prepaid pass.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const id = () => crypto.randomUUID()

async function cafe() {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  const manager = await t.person(company, 'manager', { pin: '246810' })
  const cashier = await t.person(company, 'cashier')
  await manager.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
  const planId = id()
  await manager.call(guestsApi.saveMealPlan, {
    params: { id: planId },
    body: { name: '20 lattes a month', priceFils: 30_000, uses: 20, menuItemIds: [menu.items.latte] },
  })
  const guest = await company.owner.call(guestsApi.create, {
    body: { name: 'Layla', phones: ['0501230009'] },
  })
  return { company, menu, manager, cashier, planId, guest }
}

describe('a subscription', () => {
  it('is sold by a cashier at the plan’s price, used like a pass, and renewed when the month is ending', async () => {
    const c = await cafe()
    const sold = await c.manager.call(paymentsApi.subscribe, {
      body: { paymentId: id(), planId: c.planId, guestId: c.guest.id, method: 'cash' },
    })
    const list = async () => c.manager.call(guestsApi.subscriptions)
    expect(await list()).toMatchObject([
      { guestName: 'Layla', status: 'active', periodEnd: '2027-01-31', usesLeft: 20, due: false },
    ])
    const bill = await counterOrder(c.cashier, [{ menuItemId: c.menu.items.latte, qty: 1_000 }])
    await c.cashier.call(paymentsApi.usePass, {
      params: { id: bill.checkId },
      body: { paymentId: id(), code: sold.code },
    })
    expect((await list())[0]?.usesLeft).toBe(19)

    const renew = () =>
      c.manager.call(paymentsApi.renewSubscription, {
        params: { id: sold.subscriptionId },
        body: { paymentId: id(), method: 'cash' },
      })
    await expect(renew()).rejects.toMatchObject({ code: 'renew_early' })
    t.clock.set('2027-01-29T08:00:00Z')
    expect((await list())[0]?.due).toBe(true)
    await renew()
    // The next month starts when this one ends.
    expect(await list()).toMatchObject([{ periodEnd: '2027-02-28', usesLeft: 20, due: false }])
    await t.drainEvents()
    const { trialBalance } = await c.company.owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-02-28' },
    })
    const owed = trialBalance.find((a) => a.name === 'Gift cards not yet used')
    // Two months paid, one latte used at 15.00.
    expect((owed?.creditFils ?? 0) - (owed?.debitFils ?? 0)).toBe(58_500)
  })

  it('can be paused and ended by the guest from their own link', async () => {
    const c = await cafe()
    const sold = await c.manager.call(paymentsApi.subscribe, {
      body: { paymentId: id(), planId: c.planId, guestId: c.guest.id, method: 'cash' },
    })
    const [row] = await c.manager.call(guestsApi.subscriptions)
    const token = row?.token as string
    const phone = t.anonymous()
    t.clock.set('2027-01-11T08:00:00Z')
    expect(await phone.call(guestsApi.mySubscription, { params: { token } })).toMatchObject({
      plan: '20 lattes a month',
      status: 'active',
      usesLeft: 20,
    })
    // The same plan for the phone's wallet, found at the till by the guest's regular number.
    const card = await phone.call(guestsApi.myPlanWallet, { params: { token } })
    const pass = unzip(card.apple ?? '')['pass.json']?.toString() ?? ''
    expect(pass).toContain('20 lattes a month')
    expect(pass).toContain(c.guest.regularNumber)
    const act = (action: 'pause' | 'resume' | 'end') =>
      phone.call(guestsApi.changeSubscription, { params: { token }, body: { action } })
    await act('pause')
    // Held while paused, and no day of it runs out.
    const bill = await counterOrder(c.cashier, [{ menuItemId: c.menu.items.latte, qty: 1_000 }])
    const use = () =>
      c.cashier.call(paymentsApi.usePass, {
        params: { id: bill.checkId },
        body: { paymentId: id(), code: sold.code },
      })
    await expect(use()).rejects.toMatchObject({ code: expect.stringMatching(/balance_too_low|card_on_hold/) })
    t.clock.set('2027-01-25T08:00:00Z')
    await act('resume')
    // 20 days were left on 11 January: they start again now.
    expect(await phone.call(guestsApi.mySubscription, { params: { token } })).toMatchObject({
      status: 'active',
      periodEnd: '2027-02-14',
      usesLeft: 20,
    })
    await c.cashier.call(paymentsApi.usePass, {
      params: { id: bill.checkId },
      body: { paymentId: id(), code: sold.code },
    })
    await act('end')
    expect(await phone.call(guestsApi.mySubscription, { params: { token } })).toMatchObject({
      status: 'ended',
      usesLeft: 19,
    })
    await expect(act('resume')).rejects.toMatchObject({ code: 'subscription_ended' })
    await expect(phone.call(guestsApi.myPlanWallet, { params: { token } })).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      phone.call(guestsApi.mySubscription, { params: { token: 'nothing-here' } }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('does not show another card’s code to whoever renews with its payment number', async () => {
    const c = await cafe()
    const card = await c.manager.call(paymentsApi.sellValue, {
      body: { paymentId: id(), kind: 'gift_card', amountFils: 50_000, method: 'cash' },
    })
    await expect(
      c.cashier.call(paymentsApi.renewSubscription, {
        params: { id: id() },
        body: { paymentId: card.paymentId, method: 'cash' },
      }),
    ).rejects.toMatchObject({ code: 'payment_reused' })
    const sold = await c.manager.call(paymentsApi.subscribe, {
      body: { paymentId: id(), planId: c.planId, guestId: c.guest.id, method: 'cash' },
    })
    t.clock.set('2027-01-29T08:00:00Z')
    const paymentId = id()
    const renew = (who: typeof c.manager) =>
      who.call(paymentsApi.renewSubscription, {
        params: { id: sold.subscriptionId },
        body: { paymentId, method: 'cash' },
      })
    const first = await renew(c.manager)
    // The till that lost the answer gets it again; nobody else does.
    expect(await renew(c.manager)).toEqual(first)
    await expect(renew(c.cashier)).rejects.toMatchObject({ code: 'payment_reused' })
  })

  it('keeps a pass held by a card company, whatever is paused and resumed', async () => {
    const c = await cafe()
    const sold = await c.manager.call(paymentsApi.subscribe, {
      body: { paymentId: id(), planId: c.planId, guestId: c.guest.id, method: 'card' },
    })
    await t.as(c.company, (ctx) => ctx.tx.updateTable('guests.valueAccount').set({ held: true }).execute())
    for (const [action, on] of [
      ['pause', '2027-01-01'],
      ['resume', '2027-01-08'],
    ] as const) {
      t.clock.set(`${on}T08:00:00Z`)
      await c.manager.call(guestsApi.setSubscription, {
        params: { id: sold.subscriptionId },
        body: { action },
      })
    }
    const bill = await counterOrder(c.cashier, [{ menuItemId: c.menu.items.latte, qty: 1_000 }])
    await expect(
      c.cashier.call(paymentsApi.usePass, {
        params: { id: bill.checkId },
        body: { paymentId: id(), code: sold.code },
      }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/balance_too_low|card_on_hold/) })
  })

  it('is paused for at least a week, twice in twelve months, and not again on the day it went on', async () => {
    const c = await cafe()
    const sold = await c.manager.call(paymentsApi.subscribe, {
      body: { paymentId: id(), planId: c.planId, guestId: c.guest.id, method: 'cash' },
    })
    const act = (action: 'pause' | 'resume') =>
      c.manager.call(guestsApi.setSubscription, { params: { id: sold.subscriptionId }, body: { action } })
    await act('pause')
    t.clock.set('2027-01-07T08:00:00Z')
    await expect(act('resume')).rejects.toMatchObject({ code: 'pause_too_short' })
    t.clock.set('2027-01-08T08:00:00Z')
    await act('resume')
    await expect(act('pause')).rejects.toMatchObject({ code: 'pause_same_day' })
    t.clock.set('2027-01-09T08:00:00Z')
    await act('pause')
    t.clock.set('2027-01-16T08:00:00Z')
    await act('resume')
    t.clock.set('2027-01-17T08:00:00Z')
    await expect(act('pause')).rejects.toMatchObject({ code: 'pause_limit' })
    // The venue sets both numbers.
    await c.company.owner.call(guestsApi.savePauseRules, { body: { minDays: 1, perYear: 3 } })
    await act('pause')
    t.clock.set('2027-01-18T08:00:00Z')
    await act('resume')
  })
})
