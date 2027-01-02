import { identityApi, taxApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** VAT claimed on a purchase that should have come as an e-invoice, and did not. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('lists the bills with VAT claimed and no e-invoice from the supplier behind them', async () => {
  const company = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const supplierTrn = '100000000000203'
  const bill = (number: string, date: string, extra: object = {}) =>
    t.as(company, (ctx) =>
      ctx.emit('purchasing.bill_posted', {
        billId: newId(),
        supplierId: newId(),
        supplierName: 'Green Farm',
        supplierTrn,
        number,
        date,
        dueDate: date,
        lines: [{ account: 'cleaning', description: 'soap', netFils: 10_000, vatFils: 500 }],
        netFils: 10_000,
        vatFils: 500,
        totalFils: 10_500,
        recoverableVatFils: 500,
        ...extra,
      }),
    )
  // Before anybody had to send one; without a supplier's tax number; and three that count.
  await bill('OLD-1', '2026-12-31')
  await bill('NOTRN-1', '2027-08-01', { supplierTrn: null, recoverableVatFils: 0 })
  await bill('F-1', '2027-03-01')
  await bill('F-2', '2027-08-01')
  await bill('F-3', '2027-08-02')
  await t.drainEvents()
  // F-3 came as an e-invoice as well.
  await t.as(company, (ctx) =>
    ctx.tx
      .insertInto('tax.incomingEinvoice')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        providerId: 'p-1',
        supplierName: 'Green Farm',
        supplierTrn,
        number: 'F-3',
        date: '2027-08-02',
        netFils: 10_000,
        vatFils: 500,
        totalFils: 10_500,
        data: '{}',
        usedBy: null,
        receivedAt: ctx.now.toISOString(),
        legalEntityId: null,
      })
      .execute(),
  )
  expect(await company.owner.call(taxApi.missingEInvoices)).toEqual([
    { date: '2027-08-01', supplier: 'Green Farm', number: 'F-2', vatFils: 500, certain: true },
    // A supplier with a large turnover had to send it already; for a smaller one not yet.
    { date: '2027-03-01', supplier: 'Green Farm', number: 'F-1', vatFils: 500, certain: false },
  ])
})
