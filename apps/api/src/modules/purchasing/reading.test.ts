import { readFileSync } from 'node:fs'
import { purchasingApi as api, identityApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveFile } from '../../platform/files.ts'
import { readWaitingBills } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

let company: TestCompany
let supplier: string
let chicken: string

beforeEach(async () => {
  company = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100123456700003', language: 'en' },
  })
  supplier = newId()
  await company.owner.call(api.saveSupplier, {
    params: { id: supplier },
    body: { name: 'Emirates Poultry', trn: '100000000000003' },
  })
  chicken = newId()
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: chicken },
    body: { name: 'Chicken breast', category: 'poultry', baseUnit: 'g', storage: 'chilled' },
  })
})

const usePractice = () => company.owner.call(api.saveReader, { body: { provider: 'test' } })

const upload = (text: string) =>
  t.as(company, (ctx) =>
    saveFile(ctx, { data: Buffer.from(text), mime: 'text/plain', origin: 'document', isPublic: false }),
  )

const BILL = `Supplier: EMIRATES POULTRY LLC
TRN: 100000000000003
Number: EP-77
Date: 2027-01-01
Line: FRESH CHICKEN BREAST 2.5KG | 4 | ctn | 180.00 | 9.00
Line: Delivery | | | 20.00 | 1.00
Total: 230.00`

async function read(text: string) {
  const file = await upload(text)
  const { id } = await company.owner.call(api.readBill, { body: { fileId: file.id } })
  await readWaitingBills(t.app.services)
  return { id, fileId: file.id }
}

it('reads a bill into a draft, learns from what the person corrects, and uses the draft once', async () => {
  const file = await upload(BILL)
  await expect(company.owner.call(api.readBill, { body: { fileId: file.id } })).rejects.toMatchObject({
    code: 'reader_off',
  })
  await usePractice()
  await company.owner.call(api.receive, {
    body: {
      supplierId: supplier,
      lines: [
        {
          ingredientId: chicken,
          packName: 'kg',
          packQty: 1_000_000,
          packs: 10_000,
          priceFils: 1_800,
          temperatureTenthC: 30,
        },
      ],
    },
  })
  const first = await read(BILL)
  const draft = await company.owner.call(api.billDraft, { params: { id: first.id } })
  expect(draft).toMatchObject({
    status: 'ready',
    supplierId: supplier,
    number: 'EP-77',
    date: '2027-01-01',
    printed: { totalFils: 23_000 },
    lines: [
      // Found by name; a carton says nothing about grams, so the quantity is left for the person.
      { ingredientId: chicken, account: 'stock', qty: null, how: 'name', netFils: 18_000 },
      { ingredientId: null, account: 'other', how: 'none' },
    ],
  })
  expect(draft.lines[0]?.receiptLineId).not.toBeNull()

  // The person says how much four cartons are, and what the delivery charge is.
  const bill = {
    supplierId: supplier,
    number: 'EP-77',
    date: '2027-01-01',
    draftId: first.id,
    lines: [
      {
        account: 'stock' as const,
        description: 'Chicken breast',
        ingredientId: chicken,
        qty: 10_000_000,
        netFils: 18_000,
        vatFils: 900,
        receiptLineId: draft.lines[0]?.receiptLineId,
        readLine: 0,
      },
      { account: 'delivery' as const, description: 'Delivery', netFils: 2_000, vatFils: 100, readLine: 1 },
    ],
  }
  const { id } = await company.owner.call(api.postBill, { body: bill })
  expect((await company.owner.call(api.bill, { params: { id } })).fileId).toBe(first.fileId)
  await expect(
    company.owner.call(api.postBill, { body: { ...bill, number: 'EP-77b' } }),
  ).rejects.toMatchObject({ code: 'draft_used' })
  expect(await company.owner.call(api.billDrafts)).toEqual([])

  // The next bill with the same wording comes filled in.
  const second = await read(BILL.replace('EP-77', 'EP-78').replace('2.5KG | 4', '2.5KG | 2'))
  const again = await company.owner.call(api.billDraft, { params: { id: second.id } })
  expect(again.lines).toMatchObject([
    { ingredientId: chicken, qty: 5_000_000, how: 'learned', receiptLineId: null },
    { account: 'delivery', how: 'learned' },
  ])
})

it('says why a file could not be read, and can try again or throw it away', async () => {
  await usePractice()
  const { id } = await read('just a note')
  expect(await company.owner.call(api.billDrafts)).toMatchObject([
    { status: 'failed', problem: 'not_a_bill' },
  ])
  await company.owner.call(api.moveDraft, { params: { id }, body: { action: 'retry' } })
  expect(await company.owner.call(api.billDrafts)).toMatchObject([{ status: 'waiting', problem: null }])
  await company.owner.call(api.moveDraft, { params: { id }, body: { action: 'discard' } })
  expect(await company.owner.call(api.billDrafts)).toEqual([])
  await expect(
    company.owner.call(api.postBill, {
      body: {
        supplierId: supplier,
        number: 'X',
        date: '2027-01-01',
        draftId: id,
        lines: [{ account: 'other', description: 'x', netFils: 100, vatFils: 0 }],
      },
    }),
  ).rejects.toMatchObject({ code: 'draft_not_ready' })
})

it('is for people who enter bills, in their own branch, and keeps the key secret', async () => {
  const state = await company.owner.call(api.saveReader, {
    body: { provider: 'claude', apiKey: 'sk-secret' },
  })
  expect(state).toMatchObject({ provider: 'claude', hasKey: true })
  expect(JSON.stringify(state)).not.toContain('sk-secret')
  await usePractice()
  const { id, fileId } = await read(BILL)
  const keeper = await t.person(company, 'store_keeper')
  await expect(keeper.call(api.billDraft, { params: { id } })).rejects.toMatchObject({ status: 403 })
  await expect(keeper.call(api.reader)).rejects.toMatchObject({ status: 403 })
  const other = await t.company()
  await expect(other.owner.call(api.billDraft, { params: { id } })).rejects.toMatchObject({ status: 404 })
  await other.owner.call(api.saveReader, { body: { provider: 'test' } })
  await expect(other.owner.call(api.readBill, { body: { fileId } })).rejects.toMatchObject({ status: 404 })
})

it('without a reading service fills a draft from the text of a PDF, and opens a photo to type from', async () => {
  const pdf = await t.as(company, (ctx) =>
    saveFile(ctx, {
      data: readFileSync(new URL('./fixtures/bill-en.pdf', import.meta.url)),
      mime: 'application/pdf',
      origin: 'document',
      isPublic: false,
    }),
  )
  const { id } = await company.owner.call(api.readBill, { body: { fileId: pdf.id } })
  await readWaitingBills(t.app.services)
  const draft = await company.owner.call(api.billDraft, { params: { id }, query: {} })
  expect(draft).toMatchObject({
    status: 'ready',
    fromFile: true,
    practice: false,
    supplierId: supplier,
    number: 'EP-2291',
    date: '2027-01-03',
    printed: { netFils: 20_000, vatFils: 1_000, totalFils: 21_000 },
    lines: [
      { text: 'Fresh chicken breast 2.5KG', ingredientId: chicken, netFils: 18_000, vatFils: 900 },
      { text: 'Delivery charge', ingredientId: null, netFils: 2_000 },
    ],
  })

  const photo = await t.as(company, async (ctx) =>
    saveFile(ctx, {
      data: await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } })
        .png()
        .toBuffer(),
      mime: 'image/png',
      origin: 'document',
      isPublic: false,
    }),
  )
  const typed = await company.owner.call(api.readBill, { body: { fileId: photo.id } })
  await readWaitingBills(t.app.services)
  expect(await company.owner.call(api.billDraft, { params: { id: typed.id }, query: {} })).toMatchObject({
    status: 'ready',
    fromFile: true,
    lines: [],
  })
})
