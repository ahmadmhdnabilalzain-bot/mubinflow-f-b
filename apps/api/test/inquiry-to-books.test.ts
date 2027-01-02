import { cateringApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { books, giveTrn } from './payments-fixture.ts'

// One catering event from the phone call to the trial balance: quotation, deposit in cash, the balance by bank,
// one invoice credited and taken again, the drawer counted.

const id = () => crypto.randomUUID()
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('from an inquiry to the books', () => {
  it('accounts for every fil', async () => {
    const company = await t.company({ venueTypes: ['catering'] })
    await giveTrn(company)
    const owner = company.owner
    const shift = await owner.call(paymentsApi.openShift, { body: { drawer: 'Office', floatFils: 10_000 } })
    const eventId = id()
    await owner.call(cateringApi.saveEvent, {
      params: { id: eventId },
      body: { title: 'Iftar', clientName: 'Haddad family', day: '2027-02-10', guests: 45 },
    })
    const quoted = await owner.call(cateringApi.addQuote, {
      params: { id: eventId },
      body: {
        id: id(),
        guests: 45,
        lines: [
          { id: id(), kind: 'per_head', name: 'Iftar menu', unitFils: 9_999 },
          { id: id(), kind: 'fixed', name: 'Service staff', unitFils: 77_777 },
        ],
      },
    })
    const total = 45 * 9_999 + 77_777
    expect(quoted.totalFils).toBe(total)
    await owner.call(cateringApi.accept, { params: { id: eventId }, body: { version: 1 } })
    const take = (amountFils: number, method: 'cash' | 'bank_transfer') =>
      owner.call(cateringApi.takePayment, {
        params: { id: eventId },
        body: { paymentId: id(), method, amountFils },
      })
    const deposit = 100_000
    await take(deposit, 'cash')
    const full = await take(total - deposit, 'bank_transfer')
    const balanceInvoice = full.invoices.at(-1)?.invoiceId as string

    // The balance went to the wrong client name: credited, and the money returned by bank.
    await owner.call(paymentsApi.refund, {
      params: { id: balanceInvoice },
      body: { refundId: id(), reason: 'Wrong company on the invoice' },
    })
    await t.drainEvents()
    expect((await owner.call(cateringApi.event, { params: { id: eventId } })).paidFils).toBe(deposit)
    const again = await take(total - deposit, 'bank_transfer')
    expect(again.paidFils).toBe(total)

    const counted = await owner.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 5, count: (10_000 + deposit) / 5 }] },
    })
    expect(counted.differenceFils).toBe(0)
    await owner.call(paymentsApi.closeShift, { params: { id: shift.id }, body: { toSafeFils: deposit } })
    await t.drainEvents()

    // VAT is worked out on each invoice by itself, and the books carry exactly what the invoices say.
    const invoices = await Promise.all(
      again.invoices.map((i) => owner.call(taxApi.getInvoice, { params: { id: i.invoiceId } })),
    )
    const standing = invoices.filter((_, i) => again.invoices[i]?.creditedFils === 0)
    const vat = standing.reduce((s, d) => s + d.invoice.totals.vatFils, 0)
    const net = standing.reduce((s, d) => s + d.invoice.totals.netFils, 0)
    expect(net + vat).toBe(total)
    const b = await books(company, '2027-01-01')
    expect(Object.values(b).reduce((s, x) => s + x, 0)).toBe(0)
    expect(b.Bank).toBe(total - deposit)
    expect(b['Cash in the safe']).toBe(deposit - 10_000)
    expect(b['Cash in the tills']).toBe(10_000)
    expect(-(b['VAT collected on sales'] ?? 0)).toBe(vat)
    const sales = Object.entries(b).filter(([name]) => /sales|income/i.test(name) && !name.startsWith('VAT'))
    expect(-sales.reduce((s, [, fils]) => s + fils, 0)).toBe(net)
    expect(b['Bills not yet matched to a payment']).toBeUndefined()
  })
})
