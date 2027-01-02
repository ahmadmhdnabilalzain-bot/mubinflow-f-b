import { catalogApi, orderingApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { startOnlinePayment } from './index.ts'

/** A card payment waits at one till while somebody at another changes the same bill (open fault 270). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let first: Awaited<ReturnType<TestApp['person']>>
let second: Awaited<ReturnType<TestApp['person']>>

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  first = await t.person(company, 'cashier')
  second = await t.person(company, 'manager')
  await first.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
  await second.call(paymentsApi.openShift, { body: { drawer: 'Till 2', floatFils: 20_000 } })
})

const id = () => crypto.randomUUID()

/** Two dishes, all of it at the card machine of the first till, with no answer yet. */
async function waiting(result?: 'unsure') {
  const bill = await counterOrder(
    first,
    [menu.items.margherita, menu.items.latte].map((menuItemId) => ({ menuItemId, qty: 1_000 })),
  )
  const order = await first.call(orderingApi.order, { params: { id: bill.order.id } })
  const paymentId = id()
  await first.call(paymentsApi.startCard, {
    params: { id: bill.checkId },
    body: { paymentId, amountFils: bill.totalFils },
  })
  if (result) await first.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result } })
  return { ...bill, paymentId, lines: order.lines }
}
type Bill = Awaited<ReturnType<typeof waiting>>

/** Everything another till can do that would leave less on the bill than the card may take. */
const LOWERING: Record<string, (bill: Bill) => Promise<unknown>> = {
  'a discount': (bill) =>
    second.call(orderingApi.addDiscount, {
      params: { id: bill.order.id },
      body: { kind: 'percent', value: 5_000, reason: 'test' },
    }),
  'giving it free': (bill) =>
    second.call(orderingApi.addDiscount, {
      params: { id: bill.order.id },
      body: { kind: 'percent', value: 10_000, reason: 'test' },
    }),
  'taking a dish off': (bill) =>
    second.call(orderingApi.cancelLine, {
      params: { id: bill.lines[0]?.id ?? '' },
      body: { reason: 'test', made: false },
    }),
  'cancelling the order': (bill) =>
    second.call(orderingApi.cancelOrder, {
      params: { id: bill.order.id },
      body: { reason: 'test', made: false },
    }),
  'moving a dish away': async (bill) => {
    const other = await second.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    return second.call(orderingApi.moveLines, {
      params: { id: bill.order.id },
      body: { lineIds: [bill.lines[0]?.id ?? ''], toOrderId: other.id },
    })
  },
}

describe('while a card payment waits at a till', () => {
  for (const [what, act] of Object.entries(LOWERING)) {
    it(`${what} on another till is refused, and names the till that waits`, async () => {
      const bill = await waiting()
      await expect(act(bill)).rejects.toMatchObject({ code: 'payment_waiting', details: { till: 'Till 1' } })
      // The approved money still finds its bill.
      const answer = await first.call(paymentsApi.cardResult, {
        params: { id: bill.paymentId },
        body: { result: 'approved' },
      })
      expect(answer).toMatchObject({ openFils: 0, invoiceId: expect.any(String) })
    })
  }

  it('splitting it was refused before, and still is', async () => {
    const bill = await waiting()
    await expect(
      second.call(orderingApi.split, { params: { id: bill.order.id }, body: { by: 'even', ways: 2 } }),
    ).rejects.toMatchObject({ code: 'payment_in_progress' })
  })

  it('is just as strict once nobody knows what the machine did', async () => {
    const bill = await waiting('unsure')
    await expect(LOWERING['a discount']?.(bill)).rejects.toMatchObject({ code: 'payment_waiting' })
  })

  it('lets more be ordered, and the bill be changed once the payment is stopped', async () => {
    const bill = await waiting()
    await second.call(orderingApi.addLines, {
      params: { id: bill.order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
    await first.call(paymentsApi.cardResult, { params: { id: bill.paymentId }, body: { result: 'declined' } })
    await LOWERING['a discount']?.(bill)
  })

  it('shows on the order where it waits', async () => {
    const bill = await waiting()
    const order = await second.call(orderingApi.order, { params: { id: bill.order.id } })
    expect(order.checks[0]?.waiting).toMatchObject([{ amountFils: bill.totalFils, till: 'Till 1' }])
  })
})

describe('a card payment that was given back', () => {
  it('takes no tip any more', async () => {
    const bill = await waiting()
    const paid = await first.call(paymentsApi.cardResult, {
      params: { id: bill.paymentId },
      body: { result: 'approved' },
    })
    const invoiceId = paid.invoiceId ?? ''
    const view = await second.call(paymentsApi.refundView, { params: { id: invoiceId } })
    await second.call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: {
        refundId: id(),
        lines: view.invoice.lines.map((l) => ({ lineId: l.lineId })),
        reason: 'Wrong table',
        cardDone: true,
      },
    })
    await expect(
      first.call(paymentsApi.addCardTip, {
        params: { id: bill.paymentId },
        body: { adjustId: id(), tipFils: 500 },
      }),
    ).rejects.toMatchObject({ code: 'tip_given_back' })
    expect(await first.call(paymentsApi.cardTips)).toEqual([])
  })
})

describe('an offer that comes or goes while somebody pays (fault 278)', () => {
  /** A latte makes one pizza half price. */
  const offer = () =>
    company.owner.call(catalogApi.savePromotion, {
      params: { id: id() },
      body: {
        name: 'Latte and half a pizza',
        nameAr: null,
        kind: 'buy_get',
        buyItemIds: [menu.items.latte],
        buyQty: 1,
        getItemIds: [menu.items.margherita],
        getQty: 1,
        percentOff: 5_000,
        amountOff: null,
        code: null,
        maxPerOrder: null,
        maxPerDay: null,
        maxTotal: null,
        stackable: false,
        priority: 0,
        branchIds: null,
        channels: [],
        schedule: null,
      },
    })
  const order = (orderId: string) => second.call(orderingApi.order, { params: { id: orderId } })
  const addLatte = (orderId: string) =>
    second.call(orderingApi.addLines, {
      params: { id: orderId },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
  const answer = (paymentId: string, result: 'approved' | 'declined') =>
    first.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result } })

  async function splitInTwo() {
    await offer()
    const bill = await counterOrder(first, [{ menuItemId: menu.items.margherita, qty: 2_000 }])
    await second.call(orderingApi.split, { params: { id: bill.order.id }, body: { by: 'even', ways: 2 } })
    const half = (await order(bill.order.id)).checks.find((c) => !c.rest)
    return { orderId: bill.order.id, checkId: half?.id ?? '', fils: half?.totals.totalFils ?? 0 }
  }

  it('keeps the part while its payer changes the tip on their phone, and takes the money on it', async () => {
    await useTestGateway(company)
    const part = await splitInTwo()
    const start = (tipFils: number) =>
      t.as(company, (ctx) =>
        startOnlinePayment(ctx, {
          purpose: 'check',
          checkId: part.checkId,
          reference: 'phone-of-a-guest',
          amountFils: part.fils,
          tipFils,
          returnPath: '/t/back',
          language: 'en',
        }),
      )
    const old = await start(0)
    const more = await addLatte(part.orderId)
    expect(more.totals.discountFils).toBe(0)

    const tipped = await start(500)
    expect(tipped.paymentId).not.toBe(old.paymentId)
    // The part the guest is paying is still there, so the offer still waits.
    expect((await order(part.orderId)).checks.map((c) => c.id)).toContain(part.checkId)
    await payOnline(t, tipped.payUrl)
    await t.drainEvents()
    expect(await second.call(paymentsApi.doubts)).toEqual([])
    const after = await order(part.orderId)
    expect(after.checks.find((c) => c.id === part.checkId)).toMatchObject({ paidFils: part.fils })
  })

  it('keeps the split while a card waits on a part, and follows the order when the card is not taken', async () => {
    const part = await splitInTwo()
    const paymentId = id()
    await first.call(paymentsApi.startCard, {
      params: { id: part.checkId },
      body: { paymentId, amountFils: part.fils },
    })
    const more = await addLatte(part.orderId)
    expect(more.checks.find((c) => c.id === part.checkId)).toMatchObject({ waiting: [{ till: 'Till 1' }] })
    expect(more.totals.discountFils).toBe(0)

    await answer(paymentId, 'declined')
    expect((await order(part.orderId)).totals.discountFils).toBeGreaterThan(0)
  })

  it('follows the order again once the last of two waiting cards is not taken, whichever bill it was for', async () => {
    const part = await splitInTwo()
    const [onPart, onRest] = [id(), id()]
    await first.call(paymentsApi.startCard, {
      params: { id: part.checkId },
      body: { paymentId: onPart, amountFils: part.fils },
    })
    const rest = (await addLatte(part.orderId)).checks.find((c) => c.rest)
    await second.call(paymentsApi.startCard, {
      params: { id: rest?.id ?? '' },
      body: { paymentId: onRest, amountFils: rest?.totals.totalFils ?? 0 },
    })
    await answer(onPart, 'declined')
    expect((await order(part.orderId)).totals.discountFils).toBe(0)
    await second.call(paymentsApi.cardResult, { params: { id: onRest }, body: { result: 'declined' } })
    expect((await order(part.orderId)).totals.discountFils).toBeGreaterThan(0)
  })

  it('keeps the split while a guest has the payment page of a part open', async () => {
    await useTestGateway(company)
    const part = await splitInTwo()
    const { payUrl } = await t.as(company, (ctx) =>
      startOnlinePayment(ctx, {
        purpose: 'check',
        checkId: part.checkId,
        amountFils: part.fils,
        tipFils: 0,
        returnPath: '/t/back',
        language: 'en',
      }),
    )
    await addLatte(part.orderId)
    await payOnline(t, payUrl)
    const after = await order(part.orderId)
    expect(after.checks.find((c) => c.id === part.checkId)).toMatchObject({ status: 'paid' })
  })

  /** One of three, at the card machine, of a bill that is not split. */
  async function aThirdWaits(items: string[]) {
    await offer()
    const bill = await counterOrder(
      first,
      items.map((menuItemId) => ({ menuItemId, qty: 1_000 })),
    )
    const paymentId = id()
    await first.call(paymentsApi.startCard, {
      params: { id: bill.checkId },
      body: { paymentId, amountFils: 3_000 },
    })
    return { ...bill, paymentId }
  }

  it('takes the offer off a bill paid in part when its dish goes', async () => {
    const { margherita, latte } = menu.items
    const bill = await aThirdWaits([margherita, margherita, latte])
    const before = await order(bill.order.id)
    expect(before.totals.discountFils).toBeGreaterThan(0)
    await second.call(orderingApi.cancelLine, {
      params: { id: before.lines.find((l) => l.menuItemId === latte)?.id ?? '' },
      body: { reason: 'test', made: false },
    })
    await answer(bill.paymentId, 'approved')
    expect((await order(bill.order.id)).totals.discountFils).toBe(0)
  })

  it('gives the offer on a bill paid in part when its dish comes', async () => {
    const { margherita } = menu.items
    const bill = await aThirdWaits([margherita, margherita])
    await addLatte(bill.order.id)
    await answer(bill.paymentId, 'approved')
    expect((await order(bill.order.id)).totals.discountFils).toBeGreaterThan(0)
  })
})
