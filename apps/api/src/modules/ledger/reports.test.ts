import { ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { corporateTax } from './domain/corporate-tax.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('statements and exports', () => {
  it('balances the balance sheet, follows the money and exports the journal for every program', async () => {
    const company = await t.company()
    const accounts = await company.owner.call(ledgerApi.accounts)
    const id = (code: string) => accounts.find((a) => a.code === code)?.id as string
    const post = (debit: string, credit: string, fils: number) =>
      company.owner.call(ledgerApi.postJournal, {
        body: {
          date: '2027-01-01',
          branchId: null,
          note: 'Opening day',
          lines: [
            { accountId: id(debit), debitFils: fils, creditFils: 0 },
            { accountId: id(credit), debitFils: 0, creditFils: fils },
          ],
        },
      })
    await post('1100', '3000', 1_000_000)
    await post('1700', '1100', 300_000)
    await post('6100', '1100', 100_000)
    await post('1100', '4000', 250_000)
    const s = await company.owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-01-31' },
    })
    const of = (type: string) =>
      s.balanceSheet.filter((r) => r.type === type).reduce((a, r) => a + r.amountFils, 0)
    expect(s.profitFils).toBe(150_000)
    // What is owned equals what is owed plus what belongs to the owners, their profit included.
    expect(of('asset')).toBe(of('liability') + of('equity') + s.earningsFils)
    expect(of('asset')).toBe(1_150_000)
    expect(s.cashFlow).toMatchObject({ openingFils: 0, closingFils: 850_000 })
    expect(s.cashFlow.rows.reduce((a, r) => a + r.amountFils, 0)).toBe(850_000)

    for (const [format, header] of [
      ['general', 'Entry,Date,Account code'],
      ['xero', '*Narration'],
      ['quickbooks', ''],
      ['zoho', ''],
      ['tally', ''],
      ['odoo', ''],
    ] as const) {
      const file = await company.owner.call(ledgerApi.exportJournal, {
        query: { from: '2027-01-01', to: '2027-01-31', format },
      })
      expect(file.entries).toBe(4)
      const [first, ...rows] = file.content.trim().split(/\r?\n/)
      expect(first).toContain(header)
      expect(rows).toHaveLength(8)
      expect(file.content).toContain('3000.00')
    }
  })
})

describe('corporate tax', () => {
  const base = { year: 2027, revenueFils: 500_000_000, earlierRevenueFils: 0, addBackFils: 0 }

  it('is 9 percent of the profit above AED 375,000 once relief no longer applies', () => {
    expect(corporateTax({ ...base, profitFils: 137_500_000 })).toMatchObject({
      smallBusinessRelief: false,
      taxableFils: 137_500_000,
      taxFils: 9_000_000,
    })
    // A free zone person pays nothing on qualifying income, and 9% from the first dirham on the rest.
    const zone = { ...base, profitFils: 100_000_000, freeZonePerson: true }
    expect(corporateTax(zone)).toMatchObject({ qualifyingFils: 0, taxFils: 9_000_000 })
    expect(corporateTax({ ...zone, qualifyingFils: 60_000_000 })).toMatchObject({
      qualifyingFils: 60_000_000,
      taxFils: 3_600_000,
    })
    // Never more than there is to tax, and nothing for a company outside a free zone.
    expect(corporateTax({ ...zone, qualifyingFils: 200_000_000 }).taxFils).toBe(0)
    expect(corporateTax({ ...zone, freeZonePerson: false, qualifyingFils: 60_000_000 }).qualifyingFils).toBe(
      0,
    )
    expect(corporateTax({ ...base, profitFils: 37_500_000 }).taxFils).toBe(0)
    expect(corporateTax({ ...base, profitFils: -10_000, addBackFils: 5_000 })).toMatchObject({
      taxableFils: 0,
      taxFils: 0,
    })
  })

  it('gives no small business relief after revenue once passed the limit', () => {
    const small = { ...base, revenueFils: 100_000_000, profitFils: 137_500_000 }
    expect(corporateTax({ ...small, year: 2026 }).smallBusinessRelief).toBe(true)
    expect(corporateTax({ ...small, year: 2026, earlierRevenueFils: 400_000_000 }).smallBusinessRelief).toBe(
      false,
    )
  })
})
