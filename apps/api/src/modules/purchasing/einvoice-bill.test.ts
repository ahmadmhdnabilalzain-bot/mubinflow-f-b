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
    const draft = await owner.call(purchasingApi.billDraft, { params: { id: started.id }, query: {} })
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
})
