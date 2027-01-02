import { identityApi, ledgerApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { accountIds } from './application/accounts.ts'
import { writeEntry } from './application/journal.ts'
import { recognise } from './application/recurring.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const TRN = '100000000000003'
/** Moving the clock by weeks ends the session, so the owner signs in again. */
const later = async (company: TestCompany, iso: string) => {
  const me = await company.owner.call(identityApi.me)
  t.clock.set(iso)
  const result = await t.anonymous().call(identityApi.login, {
    body: { email: me.user.email as string, password: 'correct horse battery' },
  })
  if (result.next !== 'done') throw new Error('Sign-in did not finish')
  company.owner = new Client(t.app, {
    token: result.token,
    branchId: company.branchId,
    companyId: company.companyId,
  })
}
const setTrn = (company: TestCompany, trn: string | null) =>
  company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn, language: 'en' },
  })
const registered = async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company({ address: 'Marina Walk 1' })
  await setTrn(company, TRN)
  return company
}
const balance = async (company: TestCompany) => {
  const s = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2029-12-31' },
  })
  const net = new Map(s.trialBalance.map((r) => [r.code, r.debitFils - r.creditFils]))
  // These read costs over several years. A trial balance starts them anew each year, the profit and loss of the
  // whole stretch adds them up.
  for (const r of s.profitAndLoss) net.set(r.code, r.type === 'income' ? -r.amountFils : r.amountFils)
  expect(s.trialBalance.reduce((sum, r) => sum + r.debitFils - r.creditFils, 0)).toBe(0)
  return (code: string) => net.get(code) ?? 0
}
const account = async (company: TestCompany, code: string) =>
  (await company.owner.call(ledgerApi.accounts)).find((a) => a.code === code)?.id as string
const daily = (company: TestCompany, today: string) => t.as(company, (ctx) => recognise(ctx, today))

describe('equipment sold or thrown away', () => {
  const oven = (company: TestCompany) => ({
    name: 'Oven',
    branchId: company.branchId,
    boughtOn: '2027-01-01',
    grossFils: 1_260_000,
    vatFils: 60_000,
    months: 60,
    paidFrom: 'bank' as const,
  })

  it('sells with VAT on an invoice, books the loss and declares the sale once', async () => {
    const company = await registered()
    await company.owner.call(ledgerApi.addAsset, { body: oven(company) })
    await later(company, '2027-03-15T08:00:00Z')
    await daily(company, '2027-03-15')
    const [asset] = await company.owner.call(ledgerApi.listAssets)
    expect(asset?.valueFils).toBe(1_200_000 - 3 * 20_000)
    const sell = {
      params: { id: asset?.id as string },
      body: {
        kind: 'sell' as const,
        date: '2027-03-15',
        priceFils: 1_050_000,
        paidTo: 'bank' as const,
        buyerName: 'Second Hand Kitchens',
      },
    }
    // Two people pressing the button together.
    const both = await Promise.allSettled([
      company.owner.call(ledgerApi.disposeAsset, sell),
      company.owner.call(ledgerApi.disposeAsset, sell),
    ])
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    await t.drainEvents()
    const of = await balance(company)
    expect(of('1700')).toBe(0)
    expect(of('1710')).toBe(0)
    expect(of('2200')).toBe(-50_000)
    // Worth 1,140,000 in the books, sold for 1,000,000 without VAT.
    expect(of('6360')).toBe(140_000)
    expect(of('1100')).toBe(-1_260_000 + 1_050_000)
    const invoice = await company.owner.call(ledgerApi.assetSale, { params: sell.params })
    expect(invoice).toMatchObject({ netFils: 1_000_000, vatFils: 50_000, seller: { trn: TRN } })
    expect(invoice.number).toBe('FA-000001')
    const vat = await company.owner.call(taxApi.vatReturn, {
      query: { from: '2027-01-01', to: '2027-03-31' },
    })
    expect(vat.boxes.find((b) => b.box === '1b')).toMatchObject({ amountFils: 1_000_000, vatFils: 50_000 })
    // Nothing more is written off after it has gone.
    await daily(company, '2027-06-01')
    expect((await balance(company))('1710')).toBe(0)
  })

  it('books back the wear of the months after a sale that is recorded late', async () => {
    const company = await registered()
    await company.owner.call(ledgerApi.addAsset, { body: oven(company) })
    await later(company, '2027-04-02T08:00:00Z')
    await daily(company, '2027-04-02')
    const [asset] = await company.owner.call(ledgerApi.listAssets)
    await company.owner.call(ledgerApi.disposeAsset, {
      params: { id: asset?.id as string },
      body: { kind: 'scrap', date: '2027-01-31' },
    })
    const of = await balance(company)
    // Only January's 20,000 stays as wear.
    expect(of('6350')).toBe(20_000)
    expect(of('6360')).toBe(1_180_000)
    expect(of('1710')).toBe(0)
    expect(of('1700')).toBe(0)
  })

  it('throws away, and takes equipment that was owned already without paying for it again', async () => {
    const company = await registered()
    await later(company, '2027-01-20T08:00:00Z')
    await company.owner.call(ledgerApi.addAsset, {
      body: { ...oven(company), boughtOn: '2025-01-10', paidFrom: 'owned_before' },
    })
    let of = await balance(company)
    // Two years of sixty months were used before the books started, January is booked now.
    expect(of('1700')).toBe(1_260_000)
    expect(of('1710')).toBe(-25 * 21_000)
    expect(of('6350')).toBe(21_000)
    expect(of('1100')).toBe(0)
    expect(of('1500')).toBe(0)
    const [asset] = await company.owner.call(ledgerApi.listAssets)
    await company.owner.call(ledgerApi.disposeAsset, {
      params: { id: asset?.id as string },
      body: { kind: 'scrap', date: '2027-01-20' },
    })
    of = await balance(company)
    expect(of('6360')).toBe(1_260_000 - 25 * 21_000)
    expect(of('1700')).toBe(0)
  })
})

describe('loans', () => {
  it('books what arrives, each instalment in order, and an early repayment', async () => {
    const company = await registered()
    await company.owner.call(ledgerApi.addLoan, {
      body: {
        lender: 'Creek Bank',
        takenOn: '2027-01-01',
        principalFils: 10_000_000,
        rateBp: 600,
        months: 12,
        firstDue: '2027-02-01',
      },
    })
    const [loan] = await company.owner.call(ledgerApi.listLoans)
    const [first, second] = loan?.instalments ?? []
    const pay = (id: string, interestFils?: number) =>
      company.owner.call(ledgerApi.payInstalment, {
        params: { id },
        body: { date: '2027-01-01', ...(interestFils === undefined ? {} : { interestFils }) },
      })
    await expect(pay(second?.id as string)).rejects.toMatchObject({ code: 'pay_in_order' })
    const both = await Promise.allSettled([
      pay(first?.id as string, 51_000),
      pay(first?.id as string, 51_000),
    ])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    let of = await balance(company)
    expect(of('6340')).toBe(51_000)
    expect(of('2700')).toBe(-(10_000_000 - 810_664))
    await company.owner.call(ledgerApi.settleLoan, {
      params: { id: loan?.id as string },
      body: { date: '2027-01-01', feeFils: 9_000 },
    })
    of = await balance(company)
    expect(of('2700')).toBe(0)
    expect(of('6340')).toBe(60_000)
    expect(of('1100')).toBe(-60_000)
    expect((await company.owner.call(ledgerApi.listLoans))[0]?.owedFils).toBe(0)
    await expect(
      company.owner.call(ledgerApi.settleLoan, {
        params: { id: loan?.id as string },
        body: { date: '2027-01-01' },
      }),
    ).rejects.toMatchObject({ code: 'already_paid' })
  })

  it('shows instalments in the cash forecast', async () => {
    const company = await registered()
    await company.owner.call(ledgerApi.addLoan, {
      body: {
        lender: 'Creek Bank',
        takenOn: '2027-01-01',
        principalFils: 1_200_000,
        rateBp: 0,
        months: 12,
        firstDue: '2027-01-05',
        receivedInBank: false,
      },
    })
    const forecast = await company.owner.call(ledgerApi.cashForecast)
    expect(forecast.weeks[0]?.items).toContainEqual({ kind: 'loans', amountFils: -100_000 })
    expect((await balance(company))('1100')).toBe(0)
  })
})

describe('the tax number changes while an agreement runs', () => {
  const rent = async (company: TestCompany, extra: object = {}) =>
    company.owner.call(ledgerApi.addRecurring, {
      body: {
        name: 'Rent',
        accountId: await account(company, '6100'),
        branchId: company.branchId,
        totalFils: 12_600_000,
        vatFils: 600_000,
        startsOn: '2027-01-01',
        months: 12,
        payments: [
          { date: '2027-01-01', amountFils: 6_300_000, number: '1' },
          { date: '2027-07-01', amountFils: 6_300_000, number: '2' },
        ],
        ...extra,
      },
    })
  const clear = async (company: TestCompany, date: string) => {
    const cheque = (await company.owner.call(ledgerApi.listCheques)).find((c) => c.status === 'pending')
    await company.owner.call(ledgerApi.settleCheque, {
      params: { id: cheque?.id as string, action: 'clear' },
      body: { date },
    })
  }

  it.each([
    ['added', null, TRN, 12_300_000],
    ['removed', TRN, null, 12_300_000],
  ])('leaves nothing paid in advance when the number is %s half way', async (_, before, after, cost) => {
    const company = await registered()
    await setTrn(company, before)
    await rent(company)
    await clear(company, '2027-01-01')
    await daily(company, '2027-05-01')
    await later(company, '2027-07-02T08:00:00Z')
    await setTrn(company, after)
    await clear(company, '2027-07-02')
    await daily(company, '2027-12-31')
    const of = await balance(company)
    expect(of('1600')).toBe(0)
    expect(of('6100')).toBe(cost)
    expect(of('1500')).toBe(300_000)
  })

  it('trues up when the last cheque is paid after every month was counted', async () => {
    const company = await registered()
    await rent(company)
    await clear(company, '2027-01-01')
    await daily(company, '2027-12-31')
    await later(company, '2028-01-05T08:00:00Z')
    await setTrn(company, null)
    await clear(company, '2028-01-05')
    await daily(company, '2028-01-05')
    await daily(company, '2028-01-06')
    const of = await balance(company)
    expect(of('1600')).toBe(0)
    expect(of('6100')).toBe(12_300_000)
  })

  it('pays a licence in full on the day and spreads it over its months', async () => {
    const company = await registered()
    await company.owner.call(ledgerApi.addRecurring, {
      body: {
        name: 'Trade licence',
        accountId: await account(company, '6120'),
        branchId: company.branchId,
        totalFils: 1_200_000,
        startsOn: '2027-01-01',
        months: 12,
        paidNow: true,
      },
    })
    const of = await balance(company)
    expect(of('1100')).toBe(-1_200_000)
    expect(of('1600')).toBe(1_100_000)
    expect(await company.owner.call(ledgerApi.listRecurring)).toMatchObject([
      { leftFils: 1_100_000, nextPayment: null },
    ])
  })
})

describe('entries that arrive after the month was closed', () => {
  it('books them on the first open day and lists them with the day they belong to', async () => {
    const company = await registered()
    await later(company, '2027-02-03T08:00:00Z')
    await company.owner.call(ledgerApi.closePeriod, { body: { through: '2027-01-31' } })
    await t.as(company, async (ctx) => {
      const ids = await accountIds(ctx)
      await writeEntry(ctx, {
        sourceType: 'invoice',
        sourceKey: 'late',
        date: '2027-01-30',
        memoKey: 'invoice',
        memo: { number: 'B1-000009' },
        lines: [
          { accountId: ids.sales_clearing, fils: 500 },
          { accountId: ids.sales_food, fils: -500 },
        ],
      })
    })
    expect((await company.owner.call(ledgerApi.lateEntries)).items).toMatchObject([
      { originalDate: '2027-01-30', bookedOn: '2027-02-01', totalFils: 500, memoKey: 'invoice' },
    ])
  })
})
