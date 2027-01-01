import { identityApi, type SaleInput } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { feeProfile, issueInvoice } from './index.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const register = (c: TestCompany) =>
  c.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm Restaurant LLC', trn: '100000000000003', language: 'en' },
  })

function sale(amounts: number[], paid = amounts.reduce((a, b) => a + b, 0)): Omit<SaleInput, 'feeProfile'> {
  return {
    checkId: crypto.randomUUID(),
    orderId: null,
    orderNumber: '12',
    channel: 'waiter',
    guestId: null,
    staffId: null,
    tableName: 'T4',
    covers: 2,
    buyer: null,
    lines: amounts.map((amountFils) => ({
      lineId: crypto.randomUUID(),
      menuItemId: null,
      name: 'Dish',
      nameAr: 'طبق',
      type: 'food',
      qty: 1_000,
      soldBy: 'portion',
      unitPriceFils: amountFils,
      options: [],
      grossFils: amountFils,
      discountFils: 0,
      amountFils,
      vatCategory: 'S',
      chargeable: true,
    })),
    payments: [{ paymentId: crypto.randomUUID(), method: 'cash', amountFils: paid, tipFils: 0 }],
  }
}
const issue = (c: TestCompany, input: Omit<SaleInput, 'feeProfile'>) =>
  t.as(c, async (ctx) =>
    issueInvoice(ctx, { ...input, feeProfile: await feeProfile(ctx, { channel: 'waiter' }) }),
  )

describe('issuing invoices', () => {
  it('charges no VAT while the company is not registered', async () => {
    const receipt = await issue(company, sale([10_500]))
    expect(receipt).toMatchObject({ kind: 'receipt', totals: { vatFils: 0, totalFils: 10_500 } })
  })

  it('takes VAT out of the menu price once registered', async () => {
    await register(company)
    const invoice = await issue(company, sale([10_500, 2_100]))
    expect(invoice).toMatchObject({
      kind: 'simplified',
      totals: { netFils: 12_000, vatFils: 600, totalFils: 12_600 },
    })
  })

  it('issues a full invoice when a company asks for one', async () => {
    const invoice = await issue(company, {
      ...sale([10_500]),
      buyer: { name: 'Gulf Trading LLC', trn: '100000000000003' },
    })
    expect(invoice.kind).toBe('full')
  })

  it('numbers invoices without gaps, also when many close at once or one fails', async () => {
    const other = await t.company()
    await expect(issue(other, sale([1_000], 900))).rejects.toMatchObject({ code: 'payment_mismatch' })
    const numbers = (await Promise.all(Array.from({ length: 10 }, () => issue(other, sale([1_000]))))).map(
      (i) => i.number,
    )
    expect(numbers.sort()).toEqual(
      Array.from({ length: 10 }, (_, i) => `B1-${String(i + 1).padStart(6, '0')}`),
    )
  })

  it('gives each branch its own series', async () => {
    const second = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Two', emirate: 'AUH', venueTypes: ['cafe'] },
    })
    const invoice = await issue({ ...company, branchId: second.id }, sale([500]))
    expect(invoice.number).toBe('B2-000001')
  })

  it('never invoices the same check twice and never changes an invoice', async () => {
    const once = sale([700])
    await issue(company, once)
    await expect(issue(company, once)).rejects.toThrow(/unique|duplicate/)
    await expect(
      t.as(company, (ctx) => ctx.tx.updateTable('tax.invoice').set({ totalFils: 1 }).execute()),
    ).rejects.toThrow(/permission denied|append-only/)
  })
})
