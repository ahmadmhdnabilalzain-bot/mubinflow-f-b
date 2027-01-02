import { describe, expect, it } from 'vitest'
import { bankRows, guessColumns, readAmount, readDate } from './bank-file.ts'

describe('reading a bank statement', () => {
  it('reads dates day first and refuses what is not a date', () => {
    expect(readDate('05/01/2027')).toBe('2027-01-05')
    expect(readDate('2027-01-05')).toBe('2027-01-05')
    expect(readDate('31/02/2027')).toBeNull()
    expect(readDate('Total')).toBeNull()
  })

  it('reads amounts with separators, brackets and signs', () => {
    expect(readAmount('1,234.50')).toBe(123_450)
    expect(readAmount('(12.00)')).toBe(-1_200)
    expect(readAmount('AED -5')).toBe(-500)
    expect(readAmount('0.29')).toBe(29)
    expect(readAmount('')).toBeNull()
    expect(readAmount('n/a')).toBeNull()
  })

  it('takes money in and money out from two columns and leaves out other rows', () => {
    const map = guessColumns(['Date', 'Description', 'Debit', 'Credit', 'Reference'])
    expect(map).toMatchObject({ date: 0, description: 1, out: 2, in: 3, reference: 4, amount: -1 })
    const result = bankRows(
      [
        ['02/01/2027', 'Card payout', '', '500.00', 'X1'],
        ['03/01/2027', 'Rent', '1,000.00', '', ''],
        ['', 'Closing balance', '', '', ''],
      ],
      map,
    )
    expect(result.rows.map((r) => r.amountFils)).toEqual([50_000, -100_000])
    expect(result.skipped).toBe(1)
  })
})
