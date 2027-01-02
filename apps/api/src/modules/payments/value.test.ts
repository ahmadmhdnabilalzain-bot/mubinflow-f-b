import { guestsApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { applyPayment } from '../ordering/index.ts'
import { onlinePayment, startOnlinePayment } from './index.ts'

// Gift cards, rewards, money that ends up on no bill, refunds nobody confirmed, and payouts.

let t: TestApp
let company: TestCompany
let menu: SeededMenu
const TODAY = '2027-01-01'

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
})

const id = () => crypto.randomUUID()
const owner = () => company.owner
const order = (items: ('margherita' | 'latte')[] = ['margherita']) =>
  counterOrder(
    owner(),
    items.map((item) => ({ menuItemId: menu.items[item], qty: 1_000 })),
  )
const view = (checkId: string) => owner().call(paymentsApi.check, { params: { id: checkId } })
const closeBooks = async () => {
  await t.drainEvents()
  return books(company, TODAY)
}
const balanced = (b: Record<string, number>) => Object.values(b).reduce((a, x) => a + x, 0)

async function onlinePaid(checkId: string, amountFils: number) {
  const started = await t.as(company, (ctx) =>
    startOnlinePayment(ctx, {
      purpose: 'check',
      checkId,
      amountFils,
      tipFils: 0,
      returnPath: '/t/back',
      language: 'en',
    }),
  )
  return started
}

describe('gift cards', () => {
  it('pay a bill, and get the money back on the same card', async () => {
    const card = await owner().call(guestsApi.issueValue, { body: { kind: 'gift_card', amount: 20_000 } })
    const bill = await order()
    const left = () => owner().call(paymentsApi.giftCard, { body: { code: card.code } })
    const result = await owner().call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: { paymentId: id(), method: 'gift_card', amountFils: bill.totalFils, code: card.code },
    })
    expect((await left()).balanceFils).toBe(20_000 - bill.totalFils)
    await owner().call(paymentsApi.refund, {
      params: { id: result.invoiceId as string },
      body: { refundId: id(), reason: 'Wrong dish' },
    })
    expect((await left()).balanceFils).toBe(20_000)
    expect(balanced(await closeBooks())).toBe(0)
  })

  it('are refused for more than is on them', async () => {
    const card = await owner().call(guestsApi.issueValue, { body: { kind: 'gift_card', amount: 100 } })
    const bill = await order()
    await expect(
      owner().call(paymentsApi.pay, {
        params: { id: bill.checkId },
        body: { paymentId: id(), method: 'gift_card', amountFils: bill.totalFils, code: card.code },
      }),
    ).rejects.toMatchObject({ code: 'balance_too_low' })
    expect((await view(bill.checkId)).openFils).toBe(bill.totalFils)
  })
})

describe('rewards', () => {
  it('take points off the bill and give them back when removed', async () => {
    await owner().call(guestsApi.saveLoyaltySettings, {
      body: { pointsPerAed: 1, pointValueFils: 5, expiryMonths: 0, birthdayPoints: 0, tiers: [] },
    })
    const rewardId = id()
    await owner().call(guestsApi.saveReward, {
      params: { id: rewardId },
      body: { name: 'AED 10 off', paysWith: 'points', cost: 100, gives: 'amount', amountFils: 1_000 },
    })
    const guest = await owner().call(guestsApi.create, { body: { name: 'Layla', phones: ['0501234567'] } })
    await owner().call(guestsApi.adjustLoyalty, {
      params: { id: guest.id },
      body: { amount: 150, reason: 'Moved from paper card' },
    })
    const bill = await order()
    await owner().call(orderingApi.attachGuest, {
      params: { id: bill.order.id },
      body: { guestId: guest.id },
    })
    expect((await view(bill.checkId)).loyalty).toMatchObject({ points: 150, applied: null })

    const path = { params: { id: bill.checkId } }
    await owner().call(paymentsApi.addReward, { ...path, body: { rewardId } })
    expect(await view(bill.checkId)).toMatchObject({
      openFils: bill.totalFils - 1_000,
      loyalty: { points: 50, applied: { rewardId } },
    })
    await owner().call(paymentsApi.removeReward, path)
    expect(await view(bill.checkId)).toMatchObject({
      openFils: bill.totalFils,
      loyalty: { points: 150, applied: null },
    })
  })
})

describe('a reward while a terminal is taking the bill', () => {
  it('is refused until the terminal has answered, and no points are taken', async () => {
    await owner().call(guestsApi.saveLoyaltySettings, {
      body: { pointsPerAed: 1, pointValueFils: 5, expiryMonths: 0, birthdayPoints: 0, tiers: [] },
    })
    const rewardId = id()
    await owner().call(guestsApi.saveReward, {
      params: { id: rewardId },
      body: { name: 'AED 10 off', paysWith: 'points', cost: 100, gives: 'amount', amountFils: 1_000 },
    })
    const guest = await owner().call(guestsApi.create, { body: { name: 'Omar', phones: ['0501234568'] } })
    await owner().call(guestsApi.adjustLoyalty, {
      params: { id: guest.id },
      body: { amount: 150, reason: 'Moved from paper card' },
    })
    const bill = await order()
    await owner().call(orderingApi.attachGuest, {
      params: { id: bill.order.id },
      body: { guestId: guest.id },
    })
    const path = { params: { id: bill.checkId } }
    const paymentId = id()
    await owner().call(paymentsApi.startCard, { ...path, body: { paymentId, amountFils: bill.totalFils } })

    await expect(owner().call(paymentsApi.addReward, { ...path, body: { rewardId } })).rejects.toMatchObject({
      code: 'payment_in_progress',
    })
    expect(await view(bill.checkId)).toMatchObject({
      openFils: bill.totalFils,
      loyalty: { points: 150, applied: null },
    })
    await owner().call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'declined' } })
    await owner().call(paymentsApi.addReward, { ...path, body: { rewardId } })
    expect((await view(bill.checkId)).openFils).toBe(bill.totalFils - 1_000)
  })
})

describe('online money that is on no bill', () => {
  /** The bill is paid at the counter while the guest is still on the payment page. */
  async function surplus(session?: 'refuses') {
    const bill = await order(['margherita', 'latte'])
    const started = await onlinePaid(bill.checkId, bill.totalFils)
    await t.as(company, (ctx) =>
      applyPayment(ctx, bill.checkId, {
        paymentId: id(),
        method: 'card',
        amountFils: bill.totalFils,
        tipFils: 0,
      }),
    )
    // The guest was already past the page: the company has the money.
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('payments.testSession')
        .set({ state: session ?? 'paid' })
        .where('id', '=', started.paymentId)
        .execute(),
    )
    await t.as(company, (ctx) => onlinePayment(ctx, started.paymentId))
    return { bill, paymentId: started.paymentId }
  }
  const decide = (attemptId: string, decision: 'apply' | 'refund' | 'not_taken') =>
    owner().call(paymentsApi.resolve, { params: { id: attemptId }, body: { decision } })

  it('goes back by itself, once, and the guest is told', async () => {
    const { paymentId } = await surplus()
    expect(await owner().call(paymentsApi.doubts)).toEqual([])
    const told = await t.as(company, (ctx) => onlinePayment(ctx, paymentId))
    expect(told).toMatchObject({ state: 'failed', returned: true })
    const b = await closeBooks()
    expect(b['Online payments on the way to the bank']).toBeUndefined()
    expect(b['Bills not yet matched to a payment']).toBeUndefined()
  })

  it('waits for a person when the company will not send it', async () => {
    const { paymentId } = await surplus('refuses')
    const [doubt] = await owner().call(paymentsApi.doubts)
    expect(doubt).toMatchObject({ id: paymentId, received: true, openFils: 0 })
    await expect(decide(paymentId, 'apply')).rejects.toMatchObject({ code: 'does_not_fit' })
    await expect(decide(paymentId, 'not_taken')).rejects.toMatchObject({ code: 'decision_not_possible' })
    await t.as(company, (ctx) =>
      ctx.tx.updateTable('payments.testSession').set({ state: 'paid' }).where('id', '=', paymentId).execute(),
    )
    await decide(paymentId, 'refund')
    await expect(decide(paymentId, 'refund')).rejects.toMatchObject({ code: 'already_decided' })
    expect(await owner().call(paymentsApi.doubts)).toEqual([])
  })

  it('is not taken by a page opened before the bill changed, and the page says why', async () => {
    const bill = await order()
    const started = await onlinePaid(bill.checkId, bill.totalFils)
    await owner().call(orderingApi.addLines, {
      params: { id: bill.order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
    const shown = await t.app.http.inject({ method: 'GET', url: new URL(started.payUrl).pathname })
    expect(shown.body).toContain('The bill has changed')
    expect(shown.body).not.toContain('<button')
    await payOnline(t, started.payUrl)
    expect((await view(bill.checkId)).openFils).toBeGreaterThan(bill.totalFils)
    expect(await t.as(company, (ctx) => onlinePayment(ctx, started.paymentId))).toMatchObject({
      state: 'waiting',
    })
  })

  it('has its page closed as soon as the bill is paid another way', async () => {
    const bill = await order()
    const started = await onlinePaid(bill.checkId, bill.totalFils)
    await t.as(company, (ctx) =>
      applyPayment(ctx, bill.checkId, {
        paymentId: id(),
        method: 'card',
        amountFils: bill.totalFils,
        tipFils: 0,
      }),
    )
    const shown = await t.app.http.inject({ method: 'GET', url: new URL(started.payUrl).pathname })
    expect(shown.body).toContain('already paid')
    await t.drainEvents()
    expect(await t.as(company, (ctx) => onlinePayment(ctx, started.paymentId))).toMatchObject({
      state: 'failed',
    })
  })
})

describe('a refund the payment company does not answer', () => {
  it('waits for a person, and is sent once when asked again', async () => {
    const bill = await order()
    const started = await onlinePaid(bill.checkId, bill.totalFils)
    await payOnline(t, started.payUrl)
    const invoiceId = (await view(bill.checkId)).invoiceId as string
    const session = (state: 'paid' | 'unreachable') =>
      t.as(company, (ctx) =>
        ctx.tx
          .updateTable('payments.testSession')
          .set({ state })
          .where('id', '=', started.paymentId)
          .execute(),
      )
    await session('unreachable')
    const result = await owner().call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: { refundId: id(), reason: 'Cold food' },
    })
    expect(result).toMatchObject({ inDoubt: true, totalFils: bill.totalFils })
    const [doubt] = await owner().call(paymentsApi.doubts)
    expect(doubt).toMatchObject({ kind: 'refund', problem: 'gateway_unreachable' })
    // The money is spoken for: a second refund cannot send it again.
    expect((await owner().call(paymentsApi.refundView, { params: { id: invoiceId } })).givenBackFils).toBe(
      bill.totalFils,
    )

    await session('paid')
    const again = await owner().call(paymentsApi.resolve, {
      params: { id: doubt?.id as string },
      body: { decision: 'refund' },
    })
    expect(again.state).toBe('paid')
    const b = await closeBooks()
    expect(b['Online payments on the way to the bank']).toBeUndefined()
    expect(b['Bills not yet matched to a payment']).toBeUndefined()
  })
})

describe('a refund of two online payments', () => {
  it('stays on record when the first gets no answer and the second is refused', async () => {
    const bill = await order()
    const half = Math.floor(bill.totalFils / 2)
    const pay = async (amountFils: number) => {
      const started = await onlinePaid(bill.checkId, amountFils)
      await payOnline(t, started.payUrl)
      t.clock.advance({ minutes: 1 })
      return started.paymentId
    }
    const first = await pay(half)
    const second = await pay(bill.totalFils - half)
    const invoiceId = (await view(bill.checkId)).invoiceId as string
    const answers = (paymentId: string, state: 'refuses' | 'unreachable') =>
      t.as(company, (ctx) =>
        ctx.tx.updateTable('payments.testSession').set({ state }).where('id', '=', paymentId).execute(),
      )
    // The last payment is given back first.
    await answers(second, 'unreachable')
    await answers(first, 'refuses')

    const result = await owner().call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: { refundId: id(), reason: 'Cold food' },
    })

    expect(result).toMatchObject({ inDoubt: true, totalFils: bill.totalFils })
    expect(result.creditNoteId).toBeTruthy()
    const doubts = await owner().call(paymentsApi.doubts)
    expect(doubts.map((d) => d.problem).sort()).toEqual(['gateway_unreachable', 'refund_refused'])
    const { givenBackFils, left } = await owner().call(paymentsApi.refundView, { params: { id: invoiceId } })
    expect(givenBackFils).toBe(bill.totalFils)
    expect(Object.values(left).every((qty) => qty === 0)).toBe(true)
  })
})

describe('payouts', () => {
  it('books what reached the bank and the fee, and takes each payment once', async () => {
    const bill = await order()
    const started = await onlinePaid(bill.checkId, bill.totalFils)
    await payOnline(t, started.payUrl)
    const [waiting] = await owner().call(paymentsApi.unsettled, { query: { method: 'online', until: TODAY } })
    const record = (netFils: number, settlement = id()) =>
      owner().call(paymentsApi.recordSettlement, {
        params: { id: settlement },
        body: {
          method: 'online',
          provider: 'Ziina',
          date: TODAY,
          feeFils: 100,
          feeVatFils: 5,
          netFils,
          paymentIds: [waiting?.id as string],
        },
      })
    await expect(record(bill.totalFils)).rejects.toMatchObject({ code: 'payout_mismatch' })
    // The ledger reads which account the money waits in from the payment it has booked.
    await t.drainEvents()
    await record(bill.totalFils - 105)
    await expect(record(bill.totalFils - 105)).rejects.toMatchObject({ code: 'already_paid_out' })
    expect(await owner().call(paymentsApi.settlements)).toMatchObject([
      { grossFils: bill.totalFils, payments: 1 },
    ])
    const b = await closeBooks()
    expect(b['Online payments on the way to the bank']).toBeUndefined()
    expect(b.Bank).toBe(bill.totalFils - 105)
  })
})
