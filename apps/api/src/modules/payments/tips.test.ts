import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>
const TODAY = '2027-01-01'

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  cashier = await t.person(company, 'cashier')
  manager = await t.person(company, 'manager', { pin: '246810' })
})

const id = () => crypto.randomUUID()
const byCard = async (tipFils = 0) => {
  const bill = await counterOrder(cashier, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
  const paymentId = id()
  await cashier.call(paymentsApi.startCard, {
    params: { id: bill.checkId },
    body: { paymentId, amountFils: bill.totalFils, tipFils },
  })
  await cashier.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'approved' } })
  return { ...bill, paymentId }
}
const addTip = (paymentId: string, tipFils: number, adjustId = id()) =>
  cashier.call(paymentsApi.addCardTip, { params: { id: paymentId }, body: { adjustId, tipFils } })

describe('a tip written on the slip after the card was taken', () => {
  it('is added once, owed to the same person and expected from the card company', async () => {
    const paid = await byCard(100)
    const adjustId = id()
    await Promise.all([addTip(paid.paymentId, 500, adjustId), addTip(paid.paymentId, 500, adjustId)])
    await addTip(paid.paymentId, 500, adjustId)

    const [listed] = await cashier.call(paymentsApi.cardTips)
    expect(listed).toMatchObject({ paymentId: paid.paymentId, amountFils: paid.totalFils, tipFils: 600 })

    await t.drainEvents()
    const b = await books(company, TODAY)
    expect(b['Tips belonging to staff']).toBe(-600)
    expect(Object.values(b).reduce((a, x) => a + x, 0)).toBe(0)

    const day = await manager.call(paymentsApi.dayReport, { params: { day: TODAY } })
    // Still one card payment, with the whole of its tip.
    expect(day.taken).toEqual([{ method: 'card', count: 1, amountFils: paid.totalFils, tipFils: 600 }])
  })

  it('goes back with the tips of a refund', async () => {
    const paid = await byCard()
    await addTip(paid.paymentId, 500)
    const view = await cashier.call(paymentsApi.check, { params: { id: paid.checkId } })
    const preview = await manager.call(paymentsApi.refundPreview, {
      params: { id: view.invoiceId as string },
      body: { tips: true },
    })
    expect(preview.totalFils).toBe(paid.totalFils + 500)
  })

  it('is neither offered nor taken on a bill that was given back, at the till or by a credit note', async () => {
    const atTill = await byCard()
    const byNote = await byCard()
    const invoiceOf = async (checkId: string) =>
      (await cashier.call(paymentsApi.check, { params: { id: checkId } })).invoiceId as string
    await manager.call(paymentsApi.refund, {
      params: { id: await invoiceOf(atTill.checkId) },
      body: { refundId: id(), reason: 'Cold food', tips: false, cardDone: true },
    })
    await company.owner.call(paymentsApi.creditInvoice, {
      params: { id: await invoiceOf(byNote.checkId) },
      body: { refundId: id(), reason: 'Disputed', lines: null },
    })
    expect(await cashier.call(paymentsApi.cardTips)).toEqual([])
    for (const paid of [atTill, byNote]) {
      await expect(addTip(paid.paymentId, 100)).rejects.toMatchObject({ code: 'tip_given_back' })
    }
  })

  it('is refused when it is larger than the bill, after a payout, or on another day', async () => {
    const paid = await byCard()
    await expect(addTip(paid.paymentId, paid.totalFils + 1)).rejects.toMatchObject({ code: 'tip_large' })
    await company.owner.call(paymentsApi.recordSettlement, {
      params: { id: id() },
      body: {
        method: 'card',
        provider: 'Bank',
        date: TODAY,
        paymentIds: [paid.paymentId],
        feeFils: 0,
        feeVatFils: 0,
        netFils: paid.totalFils,
      },
    })
    await expect(addTip(paid.paymentId, 100)).rejects.toMatchObject({ code: 'tip_paid_out' })
    const late = await byCard()
    t.clock.advance({ days: 2 })
    await expect(addTip(late.paymentId, 100)).rejects.toMatchObject({ code: 'tip_late' })
    expect(await cashier.call(paymentsApi.cardTips)).toEqual([])
  })
})
