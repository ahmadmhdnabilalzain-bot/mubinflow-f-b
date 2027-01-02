import { describe, expect, it } from 'vitest'
import { parseBillRows } from './bill-text.ts'

describe('a bill made out of rows of text', () => {
  it('finds the lines when the columns have run together', () => {
    const bill = parseBillRows([
      ['Al Noor Trading'],
      ['Date 5 Jan 2027'],
      ['Item Qty Price Amount'],
      ['Basmati rice 25kg 2 bag 110.00 220.00'],
      ['Cooking oil 3 45.50 136.50'],
      ['Grand Total 374.33'],
      ['Thank you for your business 2027'],
    ])
    expect(bill.lines).toEqual([
      { text: 'Basmati rice 25kg', quantity: 2, unit: 'bag', netAed: 220, vatAed: null },
      { text: 'Cooking oil', quantity: 3, unit: null, netAed: 136.5, vatAed: null },
    ])
    expect(bill).toMatchObject({
      supplierName: 'Al Noor Trading',
      date: '2027-01-05',
      totalAed: 374.33,
      number: null,
    })
  })

  it('reads Arabic figures and does not take the buyer for the supplier', () => {
    const bill = parseBillRows([
      ['مورد الخليج'],
      ['العميل: مطعم النخلة'],
      ['الرقم الضريبي ١٠٠١٢٣٤٥٦٧٠٠٠٠٣'],
      ['طماطم', '٥', '٦٫٠٠', '٣٠٫٠٠'],
    ])
    expect(bill.supplierTrn).toBeNull()
    expect(bill.lines).toEqual([{ text: 'طماطم', quantity: 5, unit: null, netAed: 30, vatAed: null }])
  })

  it('leaves out what it cannot tell', () => {
    const bill = parseBillRows([['Hello'], ['Please see attached'], ['Due date 31/02/2027']])
    expect(bill).toMatchObject({ number: null, date: null, totalAed: null, lines: [] })
  })
})
