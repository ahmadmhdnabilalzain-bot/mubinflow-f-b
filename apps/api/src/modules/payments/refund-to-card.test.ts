import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { holdValue } from '../guests/index.ts'

// Money given back onto a gift card has to be money the guest can spend, even when the card had run out.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const id = () => crypto.randomUUID()

/** A bill paid from a card that runs out on 5 January, asked back five days later. */
async function paidByCard(pizzas = 1) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company: TestCompany = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  const till = async () => {
    const manager = await t.person(company, 'manager')
    await manager.call(paymentsApi.openShift, {
      body: { drawer: `Till ${id().slice(0, 8)}`, floatFils: 20_000 },
    })
    return manager
  }
  const seller = await till()
  const sold = await seller.call(paymentsApi.sellValue, {
    body: { paymentId: id(), kind: 'gift_card', amountFils: 20_000, method: 'cash', expiresOn: '2027-01-05' },
  })
  const bill = await counterOrder(seller, [{ menuItemId: menu.items.margherita, qty: pizzas * 1_000 }])
  await seller.call(paymentsApi.pay, {
    params: { id: bill.checkId },
    body: { paymentId: id(), method: 'gift_card', amountFils: bill.totalFils, code: sold.code },
  })
  await t.drainEvents()
  const [row] = (await seller.call(paymentsApi.sales, { query: {} })).items
  const invoiceId = row?.invoiceId as string
  t.clock.set('2027-01-10T08:00:00Z')
  const manager = await till()
  const view = await manager.call(paymentsApi.refundView, { params: { id: invoiceId } })
  const line = view.invoice.lines[0]?.lineId as string
  const giveBack = (qty?: number) =>
    manager.call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: { refundId: id(), reason: 'Cold', lines: [{ lineId: line, qty }], tips: false, cardDone: false },
    })
  const onCard = async (code = sold.code) =>
    (await manager.call(paymentsApi.giftCard, { body: { code } })).balanceFils
  return { company, manager, sold, total: bill.totalFils, giveBack, onCard }
}

describe('money back onto a card that has run out', () => {
  it('opens the card again for the venue’s own time, and says until when', async () => {
    const c = await paidByCard()
    expect(await c.onCard()).toBe(0)
    const result = await c.giveBack()
    expect(result.cardReopened).toEqual({ codeEnd: c.sold.code.slice(-4), until: '2028-01-10' })
    // What came back can be spent. What had already lapsed stays lapsed.
    expect(await c.onCard()).toBe(c.total)
  })

  it('takes the time from the settings, six months at the least', async () => {
    const c = await paidByCard()
    const { settings } = await c.company.owner.call(paymentsApi.till)
    await expect(
      c.company.owner.call(paymentsApi.saveTillSettings, { body: { ...settings, refundedCardMonths: 5 } }),
    ).rejects.toMatchObject({ status: 422 })
    await c.company.owner.call(paymentsApi.saveTillSettings, {
      body: { ...settings, refundedCardMonths: 6 },
    })
    expect((await c.giveBack()).cardReopened?.until).toBe('2027-07-10')
  })

  it('gives part of a payment back on a new card that lasts as long', async () => {
    const c = await paidByCard(2)
    const result = await c.giveBack(1_000)
    expect(result.code).toBeTruthy()
    expect(result.cardReopened).toEqual({ codeEnd: result.code?.slice(-4), until: '2028-01-10' })
    expect(await c.onCard(result.code as string)).toBe(c.total / 2)
  })

  it('refuses a card that is held, with the reason, and gives nothing back', async () => {
    const c = await paidByCard()
    const account = await t.as(c.company, (ctx) =>
      ctx.tx.selectFrom('guests.valueAccount').select('id').executeTakeFirstOrThrow(),
    )
    await t.as(c.company, (ctx) => holdValue(ctx, account.id, true))
    await expect(c.giveBack()).rejects.toMatchObject({ code: 'card_held' })
    const view = await c.manager.call(paymentsApi.refundPreview, {
      params: { id: (await c.manager.call(paymentsApi.sales, { query: {} })).items[0]?.invoiceId as string },
      body: { lines: null, tips: false },
    })
    expect(view.totalFils).toBe(c.total)
  })
})
