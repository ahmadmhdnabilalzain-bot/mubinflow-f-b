import { cateringApi, insightsApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { books, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let co: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  co = await t.company({ venueTypes: ['catering'] })
  await giveTrn(co)
})
afterAll(() => t.close())

const newEvent = async (title = 'Wedding') => {
  const eventId = id()
  await co.owner.call(cateringApi.saveEvent, {
    params: { id: eventId },
    body: {
      title,
      clientName: 'Al Noor Events LLC',
      trn: '100000000000033',
      address: 'Dubai',
      day: '2027-02-10',
      guests: 80,
    },
  })
  return eventId
}
const quote = (eventId: string, unit: number, quoteId = id()) =>
  co.owner.call(cateringApi.addQuote, {
    params: { id: eventId },
    body: {
      id: quoteId,
      guests: 80,
      depositBp: 3_000,
      lines: [
        { id: id(), kind: 'per_head', name: 'Buffet dinner', unitFils: unit },
        { id: id(), kind: 'hire', name: 'Chafing dishes', unitFils: 3_333, qty: 7 },
        { id: id(), kind: 'fixed', name: 'Delivery and set-up', unitFils: 50_000 },
      ],
    },
  })
const pay = (
  eventId: string,
  amountFils: number,
  paymentId = id(),
  method: 'bank_transfer' | 'cash' = 'bank_transfer',
) =>
  co.owner.call(cateringApi.takePayment, { params: { id: eventId }, body: { paymentId, method, amountFils } })

describe('a catering event from inquiry to books', () => {
  it('keeps every version and invoices in parts that add up to the quote', async () => {
    const eventId = await newEvent()
    const first = id()
    await quote(eventId, 13_000, first)
    await quote(eventId, 13_000, first)
    const two = await quote(eventId, 12_000)
    expect(two.quotes.map((q) => q.version)).toEqual([2, 1])
    const total = 80 * 12_000 + 7 * 3_333 + 50_000
    expect(two.quotes[0]).toMatchObject({ totalFils: total, depositFils: Math.round(total * 0.3) })
    await expect(pay(eventId, 1_000)).rejects.toMatchObject({ code: 'not_accepted' })
    await co.owner.call(cateringApi.accept, { params: { id: eventId }, body: { version: 2 } })
    await expect(quote(eventId, 9_000)).rejects.toMatchObject({ code: 'already_accepted' })

    const depositId = id()
    await pay(eventId, two.quotes[0]?.depositFils ?? 0, depositId)
    // The same payment again issues nothing new.
    expect((await pay(eventId, two.quotes[0]?.depositFils ?? 0, depositId)).invoices).toHaveLength(1)
    await pay(eventId, 333_333)
    await expect(pay(eventId, total)).rejects.toMatchObject({ code: 'overpayment' })
    const leftover = total - (two.quotes[0]?.depositFils ?? 0) - 333_333
    const done = await pay(eventId, leftover)
    expect(done.invoices.map((i) => i.kind)).toEqual(['deposit', 'progress', 'final'])

    // Paid in three parts, the guests still come once, and no part of the payment is a best seller.
    await t.drainEvents()
    const day = '2027-01-01'
    const days = await co.owner.call(insightsApi.report, {
      params: { report: 'days' },
      query: { from: day, to: day },
    })
    expect(days.totals[days.columns.findIndex((c) => c.key === 'covers')]).toBe(80)
    const home = await co.owner.call(insightsApi.home, { query: {} })
    expect([...home.best.food, ...home.best.drinks]).toEqual([])
    expect(done.invoices.reduce((s, i) => s + i.totalFils, 0)).toBe(total)
    expect(done.paidFils).toBe(total)

    const plan = await co.owner.call(cateringApi.planFromQuote, { params: { id: eventId } })
    expect(plan.plan.map((p) => [p.kind, p.qty])).toEqual([
      ['pick', 80],
      ['hire', 7],
    ])
    expect((await co.owner.call(cateringApi.planFromQuote, { params: { id: eventId } })).plan).toHaveLength(2)

    await t.drainEvents()
    const b = await books(co, '2027-01-01')
    expect(b.Bank).toBe(total)
    expect(Object.values(b).reduce((s, x) => s + x, 0)).toBe(0)
    // Every invoice is right on its own: 5% VAT inside its total.
    expect(-(b['VAT collected on sales'] ?? 0)).toBeGreaterThan(Math.round((total * 5) / 105) - 3)
    expect(-(b['VAT collected on sales'] ?? 0)).toBeLessThan(Math.round((total * 5) / 105) + 3)
  })

  it('puts cash in the drawer, and a called-off event closes once the money is back', async () => {
    const eventId = await newEvent('Office lunch')
    await quote(eventId, 5_000)
    await co.owner.call(cateringApi.accept, { params: { id: eventId }, body: { version: 1 } })
    await expect(pay(eventId, 100_000, id(), 'cash')).rejects.toMatchObject({ code: 'no_shift' })
    await co.owner.call(paymentsApi.openShift, { body: { drawer: 'Office', floatFils: 0 } })
    const taken = await pay(eventId, 100_000, id(), 'cash')
    await expect(
      co.owner.call(cateringApi.setStatus, { params: { id: eventId }, body: { status: 'cancelled' } }),
    ).rejects.toMatchObject({ code: 'refund_first' })
    await co.owner.call(paymentsApi.refund, {
      params: { id: taken.invoices[0]?.invoiceId as string },
      body: { refundId: id(), reason: 'Called off' },
    })
    await t.drainEvents()
    const after = await co.owner.call(cateringApi.event, { params: { id: eventId } })
    expect(after.paidFils).toBe(0)
    const off = await co.owner.call(cateringApi.setStatus, {
      params: { id: eventId },
      body: { status: 'cancelled' },
    })
    expect(off.status).toBe('cancelled')
  })

  it('never asks for money again after a correction of the buyer or a credit note', async () => {
    const eventId = await newEvent('Board dinner')
    await quote(eventId, 5_000)
    await co.owner.call(cateringApi.accept, { params: { id: eventId }, body: { version: 1 } })
    const total = (await co.owner.call(cateringApi.event, { params: { id: eventId } })).totalFils as number
    const [taken] = (await pay(eventId, total)).invoices
    const corrected = await co.owner.call(taxApi.reissueInvoice, {
      params: { id: taken?.invoiceId as string },
      body: { buyer: { name: 'Al Noor Group', trn: '100000000000033', address: 'Deira', emirate: 'DXB' } },
    })
    await t.drainEvents()
    const after = await co.owner.call(cateringApi.event, { params: { id: eventId } })
    expect(after.paidFils).toBe(total)
    expect(after.invoices).toMatchObject([
      { invoiceId: corrected.id, invoiceNumber: corrected.number, creditedFils: 0 },
    ])
    await expect(pay(eventId, 100)).rejects.toMatchObject({ code: 'overpayment' })

    // Goods that were not delivered are credited in the back office: taken off what is owed, not asked for again.
    await co.owner.call(taxApi.createCreditNote, {
      body: { invoiceId: corrected.id, reason: 'Not delivered' },
    })
    await t.drainEvents()
    const credited = await co.owner.call(cateringApi.event, { params: { id: eventId } })
    expect(credited).toMatchObject({ paidFils: 0, writtenOffFils: total })
    await expect(pay(eventId, 100)).rejects.toMatchObject({ code: 'overpayment' })
  })

  it('counts the guests once, names the buyer’s emirate and keeps Arabic names on the lists', async () => {
    const eventId = id()
    await co.owner.call(cateringApi.saveEvent, {
      params: { id: eventId },
      body: {
        title: 'Gala',
        clientName: 'Al Noor Events LLC',
        trn: '100000000000033',
        address: 'Deira',
        emirate: 'DXB',
        day: '2027-02-10',
        guests: 100,
      },
    })
    await co.owner.call(cateringApi.addQuote, {
      params: { id: eventId },
      body: {
        id: id(),
        guests: 100,
        lines: [{ id: id(), kind: 'per_head', name: 'Dinner', nameAr: 'عشاء', unitFils: 5_000 }],
      },
    })
    await co.owner.call(cateringApi.accept, { params: { id: eventId }, body: { version: 1 } })
    await pay(eventId, 100_000)
    const done = await pay(eventId, 400_000)
    const documents = await Promise.all(
      done.invoices.map((i) => co.owner.call(taxApi.getInvoice, { params: { id: i.invoiceId } })),
    )
    expect(documents.map((d) => d.invoice.covers)).toEqual([100, null])
    expect(documents.map((d) => d.invoice.buyer?.emirate)).toEqual(['DXB', 'DXB'])
    const plan = await co.owner.call(cateringApi.planFromQuote, { params: { id: eventId } })
    expect(plan.plan).toMatchObject([{ name: 'Dinner', nameAr: 'عشاء' }])
  })

  it('asks before holding to a quotation that has expired', async () => {
    const eventId = await newEvent('Late answer')
    await co.owner.call(cateringApi.addQuote, {
      params: { id: eventId },
      body: {
        id: id(),
        guests: 10,
        validUntil: '2027-01-05',
        lines: [{ id: id(), kind: 'per_head', name: 'Lunch', unitFils: 5_000 }],
      },
    })
    t.clock.set('2027-01-06T08:00:00Z')
    const accept = (confirmExpired?: boolean) =>
      co.owner.call(cateringApi.accept, { params: { id: eventId }, body: { version: 1, confirmExpired } })
    await expect(accept()).rejects.toMatchObject({ code: 'quote_expired' })
    expect((await co.owner.call(cateringApi.event, { params: { id: eventId } })).status).toBe('quoted')
    expect((await accept(true)).status).toBe('accepted')
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('is closed to waiters and to other venues', async () => {
    const waiter = await t.person(co, 'waiter')
    await expect(waiter.call(cateringApi.events, { query: {} })).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    await expect(other.owner.call(cateringApi.events, { query: {} })).rejects.toMatchObject({
      code: 'pack_off',
    })
  })
})
