import { identityApi, purchasingApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { TestEInvoiceProvider, useEInvoiceProvider } from '../tax/infrastructure/einvoice-provider.ts'

let t: TestApp
const provider = new TestEInvoiceProvider()
beforeAll(async () => {
  useEInvoiceProvider(provider)
  t = await createTestApp()
})
afterAll(() => t.close())

describe('a supplier e-invoice', () => {
  it('starts a bill with its supplier and lines, and is billed once', async () => {
    const company = await t.company()
    const { owner } = company
    await owner.call(identityApi.updateCompany, {
      body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
    })
    await owner.call(taxApi.saveEInvoiceSettings, {
      body: {
        enabled: true,
        licenceAuthority: 'Dubai Economy',
        itemType: 'S',
        itemCode: '996331',
        providerAppointedOn: '2027-01-01',
        tin: null,
        iban: null,
      },
    })
    const supplierId = crypto.randomUUID()
    await owner.call(purchasingApi.saveSupplier, {
      params: { id: supplierId },
      body: { name: 'Fresh Farms', trn: '100000000000103' },
    })
    provider.inbox.set('100000000000003', [
      {
        providerId: 'in-1',
        supplierName: 'Fresh Farms LLC',
        supplierTrn: '100000000000103',
        number: 'FF-9',
        date: '2027-01-01',
        netFils: 10_000,
        vatFils: 500,
        totalFils: 10_500,
        data: { lines: [{ description: 'Cleaning of the hood', netFils: 10_000, vatFils: 500 }] },
      },
    ])
    await owner.call(taxApi.checkIncoming)
    const [incoming] = await owner.call(taxApi.listIncoming)
    const id = incoming?.id as string
    // The same draft as a photographed bill would give, and only one however often it is asked for.
    const started = await owner.call(purchasingApi.draftFromEInvoice, { params: { id } })
    expect(await owner.call(purchasingApi.draftFromEInvoice, { params: { id } })).toEqual(started)
    const draft = await owner.call(purchasingApi.billDraft, { params: { id: started.id ?? '' }, query: {} })
    expect(draft).toMatchObject({
      status: 'ready',
      einvoiceId: id,
      fileId: null,
      supplierId,
      number: 'FF-9',
      date: '2027-01-01',
      printed: { totalFils: 10_500 },
      lines: [{ netFils: 10_000, vatFils: 500, account: 'other' }],
    })

    const bill = (number: string) =>
      owner.call(purchasingApi.postBill, {
        body: {
          supplierId,
          number,
          date: '2027-01-01',
          // The first is saved from the draft, which knows its e-invoice; the second names it itself.
          ...(number === 'FF-9' ? { draftId: started.id } : { einvoiceId: id }),
          lines: [
            { account: 'maintenance', description: 'Cleaning of the hood', netFils: 10_000, vatFils: 500 },
          ],
        },
      })
    await bill('FF-9')
    await expect(bill('FF-9b')).rejects.toMatchObject({ code: 'already_used' })
    expect(await owner.call(purchasingApi.bills)).toHaveLength(1)
    expect((await owner.call(taxApi.listIncoming))[0]?.status).toBe('used')
    await expect(owner.call(purchasingApi.draftFromEInvoice, { params: { id } })).rejects.toMatchObject({
      status: 404,
    })
  })

  it('joins an e-invoice to the bill typed from paper, and remembers what a line was', async () => {
    const company = await t.company()
    const { owner } = company
    const trn = '100000000000203'
    await owner.call(identityApi.updateCompany, {
      body: { name: 'Olive', legalName: 'Olive LLC', trn, language: 'en' },
    })
    await owner.call(taxApi.saveEInvoiceSettings, {
      body: {
        enabled: true,
        licenceAuthority: 'Dubai Economy',
        itemType: 'S',
        itemCode: '996331',
        providerAppointedOn: '2027-01-01',
        tin: null,
        iban: null,
      },
    })
    const supplierId = crypto.randomUUID()
    await owner.call(purchasingApi.saveSupplier, {
      params: { id: supplierId },
      body: { name: 'Clean Co', trn: '100000000000303' },
    })
    const invoice = (providerId: string, number: string) => ({
      providerId,
      supplierName: 'Clean Co',
      supplierTrn: '100000000000303',
      number,
      date: '2027-01-01',
      netFils: 20_000,
      vatFils: 1_000,
      totalFils: 21_000,
      data: { lines: [{ description: 'Hood cleaning', netFils: 20_000, vatFils: 1_000 }] },
    })
    const bill = (number: string, extra: object = {}) =>
      owner.call(purchasingApi.postBill, {
        body: {
          supplierId,
          number,
          date: '2027-01-01',
          lines: [{ account: 'maintenance', description: 'Hood cleaning', netFils: 20_000, vatFils: 1_000 }],
          ...extra,
        },
      })
    const paper = await bill('CC-1')
    provider.inbox.set(trn, [invoice('cc-1', 'CC 1'), invoice('cc-2', 'CC-2'), invoice('cc-3', 'CC-3')])
    await owner.call(taxApi.checkIncoming)
    const incoming = new Map((await owner.call(taxApi.listIncoming)).map((i) => [i.number, i.id]))
    const start = (number: string) =>
      owner.call(purchasingApi.draftFromEInvoice, { params: { id: incoming.get(number) ?? '' } })

    // The same number written another way: joined, nothing new.
    expect(await start('CC 1')).toEqual({ id: null, billId: paper.id })

    // Typed from paper while the e-invoice was being checked: saving the draft joins it too.
    const second = await start('CC-2')
    const typed = await bill('CC-2')
    expect(await bill('CC-2', { draftId: second.id })).toEqual({ id: typed.id })
    expect(await owner.call(purchasingApi.bills)).toHaveLength(2)

    // What the line was the first time from a draft is filled in the next time.
    const third = await start('CC-3')
    await bill('CC-3', {
      draftId: third.id,
      lines: [
        { account: 'cleaning', description: 'Hood cleaning', netFils: 20_000, vatFils: 1_000, readLine: 0 },
      ],
    })
    provider.inbox.set(trn, [invoice('cc-4', 'CC-4')])
    await owner.call(taxApi.checkIncoming)
    const next = (await owner.call(taxApi.listIncoming)).find((i) => i.number === 'CC-4')?.id ?? ''
    const fourth = await owner.call(purchasingApi.draftFromEInvoice, { params: { id: next } })
    expect(
      (await owner.call(purchasingApi.billDraft, { params: { id: fourth.id ?? '' }, query: {} })).lines,
    ).toMatchObject([{ account: 'cleaning' }])
    expect((await owner.call(taxApi.listIncoming)).filter((i) => i.status === 'new')).toHaveLength(1)
  })
})
