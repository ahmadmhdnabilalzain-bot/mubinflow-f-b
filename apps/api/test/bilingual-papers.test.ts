import { orderingApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { receiptRows } from '../src/modules/devices/domain/documents.ts'
import { words } from '../src/modules/devices/infrastructure/words.ts'
import { receiptDocument } from '../src/modules/tax/index.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await giveTrn(company)
  menu = await seedMenu(t, company)
  await t.as(company, (ctx) =>
    ctx.tx.updateTable('catalog.option').set({ nameAr: 'حليب الشوفان' }).where('name', '=', 'Oat').execute(),
  )
})
afterAll(() => t.close())

describe('modifier names on printed papers', () => {
  it('are on the tax invoice and on the receipt the printer gets, in both languages', async () => {
    const { checkId, totalFils } = await counterOrder(company.owner, [
      { menuItemId: menu.items.latte, qty: 1_000, options: [{ optionId: menu.options.Oat ?? '', qty: 1 }] },
    ])
    await company.owner.call(orderingApi.printBill, { params: { id: checkId } })
    const bill = await company.owner.call(orderingApi.bill, { params: { id: checkId } })
    expect(bill.lines[0]?.options).toContainEqual(
      expect.objectContaining({ name: 'Oat', nameAr: 'حليب الشوفان' }),
    )

    const paid = await t.as(company, async (ctx) => {
      const { applyPayment } = await import('../src/modules/ordering/index.ts')
      return applyPayment(ctx, checkId, {
        paymentId: ctx.newId(),
        method: 'cash',
        amountFils: totalFils,
        tipFils: 0,
      })
    })
    await t.drainEvents()
    const invoiceId = paid.invoiceId ?? ''
    const invoice = await company.owner.call(taxApi.getInvoice, { params: { id: invoiceId } })
    expect(invoice.invoice.lines[0]?.options).toContainEqual(
      expect.objectContaining({ nameAr: 'حليب الشوفان' }),
    )

    const paper = await t.as(company, (ctx) => receiptDocument(ctx, invoiceId))
    const printed = JSON.stringify(receiptRows(paper, words))
    expect(printed).toContain('Oat')
    expect(printed).toContain('حليب الشوفان')
  })
})
