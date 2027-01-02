import { identityApi, ledgerApi, purchasingApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { deliverOrderEmails, readWaitingBills } from '../src/modules/purchasing/index.ts'
import { testMail } from '../src/modules/purchasing/infrastructure/email.ts'
import { saveFile } from '../src/platform/files.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

/**
 * One purchase, followed from the order to the books: ordered, emailed, confirmed by the supplier, received short,
 * the bill read from a file and confirmed by a person, the order closed, and the trial balance checked to the fil.
 */

let t: TestApp
let company: TestCompany
const supplierId = newId()
const chicken = newId()
const KILO = 1_000_000

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await company.owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Emirates Poultry', trn: '100123456700003', email: 'orders@poultry.example.com' },
  })
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: chicken },
    body: { name: 'Chicken breast', category: 'poultry', baseUnit: 'g', storage: 'chilled' },
  })
  await company.owner.call(stockApi.saveLevel, { params: { id: chicken }, body: { reorderQty: 5 * KILO } })
  await company.owner.call(purchasingApi.saveSending, { body: { provider: 'test' } })
  await company.owner.call(purchasingApi.saveReader, { body: { provider: 'test' } })
})
afterAll(() => t.close())

const books = async () => {
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-02' },
  })
  expect(trialBalance.reduce((s, a) => s + a.debitFils - a.creditFils, 0)).toBe(0)
  return Object.fromEntries(
    trialBalance.map((a) => [a.name, a.debitFils - a.creditFils]).filter(([, v]) => v !== 0),
  )
}

it('takes one purchase from the order to the books', async () => {
  const [suggestion] = await company.owner.call(purchasingApi.suggestions)
  expect(suggestion?.lines[0]?.ingredientId).toBe(chicken)
  const order = await company.owner.call(purchasingApi.createOrder, {
    body: {
      supplierId,
      lines: [{ ingredientId: chicken, packName: 'kg', packQty: KILO, packs: 12_000, priceFils: 1_800 }],
    },
  })
  testMail.length = 0
  await company.owner.call(purchasingApi.sendOrder, { params: { id: order.id }, body: { channel: 'email' } })
  await deliverOrderEmails(t.app.services)
  const token = /supplier-order\/([\w.-]+)/.exec(testMail[0]?.text ?? '')?.[1] ?? ''
  await t.anonymous().call(purchasingApi.confirmOrder, { params: { token } })

  // Ten of the twelve kilos come, without a batch number or a date.
  await company.owner.call(purchasingApi.receive, {
    body: {
      supplierId,
      orderId: order.id,
      lines: [
        {
          ingredientId: chicken,
          orderLineId: order.lines[0]?.id,
          packName: 'kg',
          packQty: KILO,
          packs: 10_000,
          priceFils: 1_800,
          temperatureTenthC: 30,
        },
      ],
    },
  })
  await t.drainEvents()
  expect(await books()).toEqual({
    'Food and drink in stock': 18_000,
    'Goods received, bill not yet in': -18_000,
  })
  await company.owner.call(purchasingApi.moveOrder, { params: { id: order.id }, body: { action: 'close' } })

  // The bill asks 19.00 a kilo: a dirham more than was ordered.
  const file = await t.as(company, (ctx) =>
    saveFile(ctx, {
      data: Buffer.from(
        'Supplier: Emirates Poultry\nNumber: EP-1\nDate: 2027-01-01\nLine: Chicken breast | 10 | kg | 190.00 | 9.50\nTotal: 199.50',
      ),
      mime: 'text/plain',
      origin: 'document',
      isPublic: false,
    }),
  )
  const { id: draftId } = await company.owner.call(purchasingApi.readBill, { body: { fileId: file.id } })
  await readWaitingBills(t.app.services)
  const draft = await company.owner.call(purchasingApi.billDraft, { params: { id: draftId } })
  const [read] = draft.lines
  const { id } = await company.owner.call(purchasingApi.postBill, {
    body: {
      supplierId: draft.supplierId ?? '',
      number: draft.number ?? '',
      date: draft.date ?? '',
      draftId,
      lines: [
        {
          account: 'stock',
          description: read?.text ?? '',
          ingredientId: read?.ingredientId,
          qty: read?.qty,
          netFils: read?.netFils ?? 0,
          vatFils: read?.vatFils ?? 0,
          receiptLineId: read?.receiptLineId,
          readLine: 0,
        },
      ],
    },
  })
  await t.drainEvents()
  const bill = await company.owner.call(purchasingApi.bill, { params: { id } })
  expect(bill.lines[0]).toMatchObject({ priceDifferenceFils: 1_000, orderDifferenceFils: 1_000 })
  expect(await books()).toEqual({
    'Food and drink in stock': 19_000,
    'VAT to claim back': 950,
    'Owed to suppliers': -19_950,
  })
  const [row] = await company.owner.call(stockApi.list)
  expect(row).toMatchObject({ onHandQty: 10 * KILO, unitCostMicro: 19_000 })
})
