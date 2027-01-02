import { identityApi, type ResponseOf, type SaleInput, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { feeProfile, incomingEInvoices, issueInvoice } from './index.ts'
import { TestEInvoiceProvider, useEInvoiceProvider } from './infrastructure/einvoice-provider.ts'

let t: TestApp
const provider = new TestEInvoiceProvider()
beforeAll(async () => {
  useEInvoiceProvider(provider)
  t = await createTestApp()
})
afterAll(() => t.close())

const registered = async (branch: Record<string, unknown> = {}) => {
  const company = await t.company({ address: 'Marina Walk 1', tradeLicenceNo: 'CN-1', ...branch })
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  return company
}

const sell = (
  company: TestCompany,
  amountFils: number,
  buyer: SaleInput['buyer'] = null,
  method: 'cash' | 'card' = 'card',
) =>
  t.as(company, async (ctx) =>
    issueInvoice(ctx, {
      checkId: crypto.randomUUID(),
      orderId: null,
      orderNumber: '1',
      channel: 'waiter',
      guestId: null,
      staffId: null,
      tableName: 'T1',
      covers: 2,
      buyer,
      feeProfile: await feeProfile(ctx, { channel: 'waiter' }),
      lines: [
        {
          lineId: crypto.randomUUID(),
          menuItemId: null,
          name: 'Lunch',
          nameAr: 'غداء',
          type: 'food',
          qty: 2_000,
          soldBy: 'portion',
          unitPriceFils: amountFils / 2,
          options: [],
          grossFils: amountFils,
          discountFils: 0,
          amountFils,
          vatCategory: 'S',
          chargeable: true,
        },
      ],
      payments: [{ paymentId: crypto.randomUUID(), method, amountFils, tipFils: 0 }],
    }),
  )

const buyer = { name: 'Gulf Trading LLC', trn: '100000000000003', address: 'Office 4, Deira', emirate: 'DXB' }

describe('charges of a branch', () => {
  it('asks the unsettled questions and warns before a service charge outside a hotel', async () => {
    const company = await registered()
    const body = {
      validFrom: '2027-01-01',
      serviceChargeBp: 1_000,
      serviceChargeChannels: [],
      municipalityFeeBp: 700,
      feeOnServiceCharge: null,
      vatOnFee: null,
      priceBasis: 'all_inclusive' as const,
    }
    await expect(company.owner.call(taxApi.saveFeeSettings, { body })).rejects.toMatchObject({
      code: 'fee_questions',
    })
    const answered = { ...body, feeOnServiceCharge: true, vatOnFee: true }
    await expect(company.owner.call(taxApi.saveFeeSettings, { body: answered })).rejects.toMatchObject({
      code: 'service_charge_warning',
    })
    await expect(
      company.owner.call(taxApi.saveFeeSettings, {
        body: { ...answered, acceptServiceChargeWarning: true, validFrom: '2026-12-31' },
      }),
    ).rejects.toMatchObject({ code: 'past_date' })
    const saved = await company.owner.call(taxApi.saveFeeSettings, {
      body: { ...answered, acceptServiceChargeWarning: true },
    })
    expect(saved.current).toMatchObject({ serviceChargeBp: 1_000, vatOnFee: true })
    const cashier = await t.person(company, 'cashier')
    await expect(cashier.call(taxApi.saveFeeSettings, { body: answered })).rejects.toMatchObject({
      code: 'forbidden',
    })
    const statement = await (async () => {
      await sell(company, 12_360)
      return company.owner.call(taxApi.feeStatement, { query: { month: '2027-01' } })
    })()
    expect(statement.totals).toMatchObject({ invoices: 1, feeFils: 770 })
  })

  it('suggests no rate where none was confirmed', async () => {
    const company = await t.company({ emirate: 'AJM', insideHotel: true })
    const settings = await company.owner.call(taxApi.feeSettings)
    expect(settings.suggestion).toMatchObject({ rateBp: null })
  })
})

describe('correcting the buyer', () => {
  it('credits the invoice and issues it again for the same sale, once', async () => {
    const company = await registered()
    const receipt = await sell(company, 10_500)
    const corrected = await company.owner.call(taxApi.reissueInvoice, {
      params: { id: receipt.id },
      body: { buyer },
    })
    expect(corrected).toMatchObject({
      kind: 'full',
      checkId: receipt.checkId,
      replacesInvoiceId: receipt.id,
      totals: receipt.totals,
    })
    await expect(
      company.owner.call(taxApi.reissueInvoice, { params: { id: receipt.id }, body: { buyer } }),
    ).rejects.toMatchObject({ code: 'already_credited' })
    const document = await company.owner.call(taxApi.invoiceDocument, { params: { id: corrected.id } })
    expect(document).toMatchObject({ replacesNumber: receipt.number, copy: false })
    await company.owner.call(taxApi.markPrinted, { params: { id: corrected.id } })
    const again = await company.owner.call(taxApi.invoiceDocument, { params: { id: corrected.id } })
    expect(again.copy).toBe(true)
    const list = await company.owner.call(taxApi.listInvoices, { query: { search: 'gulf' } })
    expect(list.items.map((i) => i.number)).toEqual([corrected.number])

    // Another branch and another company see nothing of it.
    const other = await t.company()
    await expect(other.owner.call(taxApi.getInvoice, { params: { id: corrected.id } })).rejects.toMatchObject(
      {
        code: 'not_found',
      },
    )
  })

  it('needs the address of a registered buyer above AED 10,000', async () => {
    const company = await registered()
    await expect(sell(company, 1_100_000, { name: 'Gulf', trn: buyer.trn })).rejects.toMatchObject({
      code: 'buyer_address_needed',
    })
  })
})

describe('list of invoices', () => {
  it('counts everything found, less refunds, also when the page shows only a part', async () => {
    const company = await registered()
    const first = await sell(company, 10_500)
    await sell(company, 21_000)
    await sell(company, 5_250)
    await company.owner.call(taxApi.reissueInvoice, { params: { id: first.id }, body: { buyer } })
    const seen: string[] = []
    let cursor: string | null = null
    do {
      const page: ResponseOf<typeof taxApi.listInvoices> = await company.owner.call(taxApi.listInvoices, {
        query: { limit: 1, ...(cursor ? { cursor } : {}) },
      })
      // Four papers, and the one that was written again counts once.
      expect(page).toMatchObject({ count: 4, salesFils: 36_750 })
      seen.push(...page.items.map((i) => i.number))
      cursor = page.nextCursor
    } while (cursor)
    expect(new Set(seen).size).toBe(4)
    expect(
      await company.owner.call(taxApi.listInvoices, { query: { search: 'gulf', limit: 1 } }),
    ).toMatchObject({ count: 1, salesFils: 10_500 })
    expect(await company.owner.call(taxApi.listInvoices, { query: { from: '2027-02-01' } })).toMatchObject({
      items: [],
      count: 0,
      salesFils: 0,
    })
  })
})

describe('VAT return', () => {
  it('sums sales and purchases, locks when filed and puts late documents into the next one', async () => {
    const company = await registered()
    const invoice = await sell(company, 10_500)
    await t.as(company, (ctx) =>
      ctx.emit('purchasing.bill_posted', {
        billId: ctx.newId(),
        supplierId: ctx.newId(),
        supplierName: 'Fresh Farms',
        number: 'FF-1',
        date: '2027-01-01',
        dueDate: '2027-01-31',
        lines: [],
        netFils: 4_000,
        vatFils: 200,
        totalFils: 4_200,
        recoverableVatFils: 200,
      }),
    )
    await t.drainEvents()
    const january = { from: '2027-01-01', to: '2027-01-31' }
    await expect(company.owner.call(taxApi.fileVatReturn, { body: january })).rejects.toMatchObject({
      code: 'period_open',
    })
    const accountant = await t.person(company, 'accountant', { name: 'Noor' })
    const email = (await company.owner.call(identityApi.listUsers)).find((u) => u.name === 'Noor')?.email
    t.clock.set('2027-02-02T08:00:00Z')
    // A month later the old sessions are over.
    const login = await t.anonymous().call(identityApi.login, {
      body: { email: email ?? '', password: 'correct horse battery' },
    })
    accountant.token = login.next === 'done' ? login.token : undefined
    const filed = await accountant.call(taxApi.fileVatReturn, { body: january })
    const box = (r: typeof filed, id: string) => r.boxes.find((b) => b.box === id)
    expect(box(filed, '1b')).toMatchObject({ amountFils: 10_000, vatFils: 500 })
    expect(box(filed, '9')).toMatchObject({ amountFils: 4_000, vatFils: 200 })
    expect(box(filed, '14')?.vatFils).toBe(300)
    await expect(accountant.call(taxApi.fileVatReturn, { body: january })).rejects.toMatchObject({
      code: 'already_filed',
    })

    // A bill of January that arrives in February belongs to February's return.
    await t.as(company, (ctx) =>
      ctx.emit('purchasing.bill_posted', {
        billId: ctx.newId(),
        supplierId: ctx.newId(),
        supplierName: 'Late Supplier',
        number: 'L-1',
        date: '2027-01-20',
        dueDate: '2027-02-20',
        lines: [],
        netFils: 1_000,
        vatFils: 50,
        totalFils: 1_050,
        recoverableVatFils: 50,
      }),
    )
    await t.drainEvents()
    const unchanged = await accountant.call(taxApi.vatReturn, { query: january })
    expect(box(unchanged, '9')?.vatFils).toBe(200)
    const february = await accountant.call(taxApi.vatReturn, {
      query: { from: '2027-02-01', to: '2027-02-28' },
    })
    expect(box(february, '9')).toMatchObject({ vatFils: 50, adjustmentFils: 50 })
    expect(february.documents).toHaveLength(1)
    expect(invoice.totals.vatFils).toBe(500)

    const file = await accountant.call(taxApi.auditFile, { query: january })
    expect(file.content).toContain(invoice.number)
    expect(file.content).toContain('Fresh Farms')
    t.clock.set('2027-01-01T08:00:00Z')
  })
})

describe('e-invoicing', () => {
  it('queues sales to companies, says what is missing, sends, retries and reports refusals', async () => {
    const company = await registered()
    const owner = company.owner
    const settings = {
      enabled: true,
      licenceAuthority: 'Department of Economy and Tourism',
      itemType: 'S' as const,
      itemCode: null,
      providerAppointedOn: '2026-12-01',
    }
    await owner.call(taxApi.saveEInvoiceSettings, { body: settings })
    await sell(company, 10_500) // a walk-in guest: not part of e-invoicing
    const invoice = await sell(company, 10_500, buyer)
    await t.drainEvents()
    const list = () => owner.call(taxApi.listEInvoices, { query: {} }).then((r) => r.items)
    let [record] = await list()
    expect(await list()).toHaveLength(1)
    expect(record).toMatchObject({ number: invoice.number, state: 'incomplete', dueBy: '2027-01-21' })
    expect(record?.problems.map((p) => p.code)).toEqual(['item_code'])

    await owner.call(taxApi.saveEInvoiceSettings, { body: { ...settings, itemCode: '9963' } })
    record = await owner.call(taxApi.retryEInvoice, { params: { id: record?.id ?? '' } })
    expect(record).toMatchObject({ state: 'accepted', attempts: 1 })
    const sent = [...provider.sent.values()].at(-1)
    expect(sent).toMatchObject({
      typeCode: '380',
      seller: { endpoint: '1000000000' },
      totals: { dueFils: 0 },
    })

    await sell(company, 2_100, { ...buyer, name: 'Bad Co [reject]' })
    await sell(company, 2_100, { ...buyer, name: 'Far Co [offline]' })
    await t.drainEvents()
    await t.app.worker.runDueSchedules()
    const states = Object.fromEntries((await list()).map((r) => [r.buyerName, r.state]))
    expect(states).toMatchObject({ 'Bad Co [reject]': 'rejected', 'Far Co [offline]': 'waiting' })
    await expect(t.as(company, (ctx) => ctx.tx.deleteFrom('tax.einvoice').execute())).rejects.toThrow(
      /permission denied/,
    )

    provider.inbox.set('100000000000003', [
      {
        providerId: 'in-1',
        supplierName: 'Fresh Farms',
        supplierTrn: '100000000000003',
        number: 'FF-9',
        date: '2027-01-01',
        netFils: 1_000,
        vatFils: 50,
        totalFils: 1_050,
        data: {},
      },
    ])
    expect(await owner.call(taxApi.checkIncoming)).toEqual({ received: 1 })
    expect(await owner.call(taxApi.checkIncoming)).toEqual({ received: 0 })
    expect(await t.as(company, (ctx) => incomingEInvoices(ctx, { status: 'new' }))).toHaveLength(1)
    const ready = await owner.call(taxApi.readiness)
    expect(ready).toMatchObject({ group: 'others', liveBy: '2027-07-01' })
    expect(ready.checks.every((c) => c.ok)).toBe(true)
  })
})
