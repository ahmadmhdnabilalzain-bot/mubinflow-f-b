import { describe, expect, it } from 'vitest'
import { auditCsv, field } from './domain/audit-file.ts'

const company = {
  nameEn: 'Palm, LLC',
  nameAr: null,
  trn: '100000000000003',
  from: '2027-01-01',
  to: '2027-03-31',
  createdOn: '2027-04-02',
}

describe('the FTA audit file', () => {
  it('has four tables in one CSV, with totals and dates the day first', () => {
    const csv = auditCsv({
      company,
      purchases: [
        {
          supplier: 'Fresh Farms',
          trn: '100000000000103',
          date: '2027-01-05',
          number: 'F-1',
          transaction: 'P1',
          line: 1,
          description: 'Onions',
          netFils: 10_000,
          vatFils: 500,
        },
        {
          supplier: 'Fresh Farms',
          trn: '100000000000103',
          date: '2027-01-05',
          number: 'F-1',
          transaction: 'P1',
          line: 2,
          description: 'Garlic',
          netFils: 2_000,
          vatFils: 100,
        },
      ],
      supplies: [
        {
          customer: 'Walk-in guests',
          trn: null,
          date: '2027-01-06',
          number: 'B1-000001',
          transaction: 'B1-000001',
          line: 1,
          description: 'Lunch',
          netFils: 10_000,
          vatFils: 500,
          code: 'SR',
        },
      ],
      ledger: [
        {
          date: '2027-01-06',
          accountCode: '1100',
          accountName: 'Bank',
          description: 'payment',
          transaction: 'J1',
          sourceDocument: 'x',
          sourceType: 'payment',
          debitFils: 10_500,
          creditFils: 0,
          balanceFils: 10_500,
        },
      ],
    })
    const lines = csv.split('\r\n')
    expect(lines[1]).toBe(
      'Palm  LLC,,100000000000003,,,,,01-01-2027,31-03-2027,02-04-2027,MubinFlow F&B,FAFv1.0.0',
    )
    expect(lines).toContain('120.00,6.00,1')
    expect(lines).toContain('100.00,5.00,1')
    expect(lines).toContain('105.00,0.00,1,AED')
    expect(lines.filter((l) => l === '')).toHaveLength(4)
    for (const line of lines) expect(line).not.toContain('"')
  })

  it('lets no text break the columns or run as a formula', () => {
    expect(field('a,b\nc"d')).toBe('a b c d')
    expect(field('=HYPERLINK(1)')).toBe("'=HYPERLINK(1)")
    expect(field('-10.00')).toBe('-10.00')
  })
})
