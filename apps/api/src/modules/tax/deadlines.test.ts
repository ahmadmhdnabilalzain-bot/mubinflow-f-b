import { identityApi, ledgerApi, type SaleInput, taxApi } from '@mubinflow/contracts'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import {
  corporateTaxPaper,
  saveCorporateTaxProfile,
  watchCorporateTax,
} from '../ledger/application/planning.ts'
import { corporateTax } from '../ledger/domain/corporate-tax.ts'
import { warnDueEInvoices } from './application/einvoicing.ts'
import { watchRegistration, watchVatReturns } from './application/reminders.ts'
import { addBusinessDays } from './domain/einvoice.ts'
import { filingPeriods } from './domain/periods.ts'
import { feeProfile, issueInvoice } from './index.ts'

/** What the business is told in time: registration, VAT return, e-invoices and corporate tax. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
afterEach(() => t.clock.set('2027-01-01T08:00:00Z'))

const register = (company: TestCompany) =>
  company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })

const sell = (company: TestCompany, amountFils: number, buyer: SaleInput['buyer'] = null) =>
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
          name: 'Banquet',
          nameAr: 'وليمة',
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
        },
      ],
      payments: [{ paymentId: crypto.randomUUID(), method: 'card', amountFils, tipFils: 0 }],
    }),
  )

const notices = (company: TestCompany) =>
  t.as(company, (ctx) =>
    ctx.tx.selectFrom('platform.notification').select(['kind', 'params']).orderBy('kind').execute(),
  )
const kinds = async (company: TestCompany) => (await notices(company)).map((n) => n.kind)

describe('VAT registration', () => {
  it('tells an unregistered business when it may, and when it must, register', async () => {
    const company = await t.company()
    await sell(company, 18_000_000)
    await t.as(company, watchRegistration)
    expect(await kinds(company)).toEqual([])
    await sell(company, 1_000_000)
    await t.as(company, watchRegistration)
    await t.as(company, watchRegistration)
    expect(await kinds(company)).toEqual(['tax.registration_voluntary'])
    await sell(company, 20_000_000)
    await t.as(company, watchRegistration)
    expect(await notices(company)).toContainEqual({
      kind: 'tax.registration_mandatory',
      params: expect.objectContaining({ sales: '390,000.00', limit: '375,000.00' }),
    })
    // Sales of more than a year ago no longer count.
    t.clock.set('2028-02-01T08:00:00Z')
    await t.as(company, watchRegistration)
    expect(await kinds(company)).toHaveLength(2)
  })

  it('says nothing to a registered business', async () => {
    const company = await t.company()
    await register(company)
    await sell(company, 50_000_000)
    await t.as(company, watchRegistration)
    expect(await kinds(company)).toEqual([])
  })
})

describe('the VAT return', () => {
  it('works out the periods that wait', () => {
    expect(filingPeriods(null, '2027-04-10')).toEqual([{ from: '2027-01-01', to: '2027-03-31' }])
    expect(filingPeriods(null, '2027-01-02')).toEqual([{ from: '2026-10-01', to: '2026-12-31' }])
    // Monthly filers stay monthly.
    expect(filingPeriods({ periodFrom: '2027-01-01', periodTo: '2027-01-31' }, '2027-04-10')).toEqual([
      { from: '2027-02-01', to: '2027-02-28' },
      { from: '2027-03-01', to: '2027-03-31' },
    ])
  })

  it('is mentioned a week before it is due, again when late, and not once filed', async () => {
    const company = await t.company()
    await register(company)
    await sell(company, 10_500)
    t.clock.set('2027-04-20T08:00:00Z')
    await t.as(company, watchVatReturns)
    expect(await kinds(company)).toEqual([])
    t.clock.set('2027-04-22T08:00:00Z')
    await t.as(company, watchVatReturns)
    await t.as(company, watchVatReturns)
    expect(await notices(company)).toMatchObject([
      { kind: 'tax.vat_return_due', params: { from: '2027-01-01', to: '2027-03-31', date: '2027-04-28' } },
    ])
    t.clock.set('2027-04-29T08:00:00Z')
    await t.as(company, watchVatReturns)
    expect(await kinds(company)).toEqual(['tax.vat_return_due', 'tax.vat_return_overdue'])

    const filed = await t.company()
    await register(filed)
    await sell(filed, 10_500)
    t.clock.set('2027-04-29T08:00:00Z')
    await filed.owner.call(taxApi.fileVatReturn, { body: { from: '2027-01-01', to: '2027-03-31' } })
    await t.as(filed, watchVatReturns)
    expect(await kinds(filed)).toEqual([])
  })
})

describe('e-invoices', () => {
  it('does not count public holidays among the 14 business days', async () => {
    const holidays = new Set(['2027-12-02', '2027-12-03'])
    expect(addBusinessDays('2027-12-01', 1, holidays)).toBe('2027-12-06')
    // National Day falls among the days: two of them, on a Thursday and a Friday.
    t.clock.set('2027-11-29T08:00:00Z')
    const company = await t.company()
    await register(company)
    await company.owner.call(taxApi.saveEInvoiceSettings, {
      body: {
        enabled: true,
        licenceAuthority: 'DED',
        itemType: 'S',
        itemCode: null,
        providerAppointedOn: '2026-12-01',
      },
    })
    await sell(company, 10_500, { name: 'Gulf', trn: '100000000000003', address: 'Deira', emirate: 'DXB' })
    await t.drainEvents()
    const { items } = await company.owner.call(taxApi.listEInvoices, { query: {} })
    expect(items[0]?.dueBy).toBe('2027-12-21')

    await t.as(company, warnDueEInvoices)
    expect(await kinds(company)).toEqual([])
    t.clock.set('2027-12-17T08:00:00Z')
    await t.as(company, warnDueEInvoices)
    expect(await kinds(company)).toEqual(['tax.einvoice_due'])
    t.clock.set('2027-12-22T08:00:00Z')
    await t.as(company, warnDueEInvoices)
    expect(await kinds(company)).toEqual(['tax.einvoice_due', 'tax.einvoice_overdue'])
  })
})

describe('corporate tax', () => {
  const base = { year: 2027, revenueFils: 100_000_000, earlierRevenueFils: 0, addBackFils: 0 }

  it('gives a free zone person no relief, and asks a tax group for an audit', () => {
    const plain = corporateTax({ ...base, profitFils: 50_000_000 })
    expect(plain).toMatchObject({ smallBusinessRelief: true, taxFils: 0, needsAudit: false })
    expect(corporateTax({ ...base, profitFils: 50_000_000, freeZonePerson: true })).toMatchObject({
      smallBusinessRelief: false,
      taxFils: 4_500_000,
      needsAudit: true,
    })
    expect(corporateTax({ ...base, profitFils: 50_000_000, taxGroup: true }).needsAudit).toBe(true)
  })

  it('reminds of the return until it is marked as filed', async () => {
    t.clock.set('2028-01-10T08:00:00Z')
    const company = await t.company()
    const accounts = await company.owner.call(ledgerApi.accounts)
    const id = (code: string) => accounts.find((a) => a.code === code)?.id as string
    await company.owner.call(ledgerApi.postJournal, {
      body: {
        date: '2027-06-01',
        branchId: null,
        note: 'Sales',
        lines: [
          { accountId: id('1100'), debitFils: 1_000, creditFils: 0 },
          { accountId: id('4000'), debitFils: 0, creditFils: 1_000 },
        ],
      },
    })
    t.clock.set('2028-07-01T08:00:00Z')
    await t.as(company, watchCorporateTax)
    expect(await kinds(company)).toEqual([])
    t.clock.set('2028-08-05T08:00:00Z')
    await t.as(company, watchCorporateTax)
    expect(await notices(company)).toMatchObject([
      { kind: 'ledger.corporate_tax_due', params: { year: 2027, date: '2028-09-30' } },
    ])
    t.clock.set('2028-10-02T08:00:00Z')
    await t.as(company, watchCorporateTax)
    expect(await kinds(company)).toHaveLength(2)

    const saved = await t.as(company, (ctx) =>
      saveCorporateTaxProfile(ctx, { freeZonePerson: 'yes', taxGroup: 'no', filedYears: [2027] }),
    )
    expect(saved.filedYears).toEqual([2027])
    t.clock.set('2028-11-02T08:00:00Z')
    await t.as(company, watchCorporateTax)
    expect(await kinds(company)).toHaveLength(2)
    const paper = await t.as(company, (ctx) => corporateTaxPaper(ctx, 2027, 0))
    expect(paper).toMatchObject({ smallBusinessRelief: false, needsAudit: true, profile: saved })
  })
})
