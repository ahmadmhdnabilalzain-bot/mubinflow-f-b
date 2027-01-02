import { describe, expect, it } from 'vitest'
import { guessReport, readReport } from './old-till-report.ts'

describe('the old till’s report of what it sold', () => {
  it('finds its columns by the headings tills use', () => {
    expect(guessReport(['Category', 'Item name', 'Items sold', 'Gross sales', 'Net sales'])).toEqual({
      name: 1,
      quantity: 2,
      amount: 3,
    })
    expect(guessReport(['الصنف', 'الكمية', 'المبلغ'])).toEqual({ name: 0, quantity: 1, amount: 2 })
  })

  it('reads figures as people write them and says which rows it could not', () => {
    const { items, unread } = readReport(
      [
        ['Karak', '3', 'AED 1,250.50'],
        ['Hummus', '1,5', '12'],
        ['Total', '', '1,262.50'],
        ['Tea', 'two', '6'],
      ],
      { name: 0, quantity: 1, amount: 2 },
    )
    expect(items).toEqual([
      { name: 'Karak', qtyMilli: 3000, amountFils: 125_050 },
      { name: 'Hummus', qtyMilli: 1500, amountFils: 1200 },
    ])
    expect(unread).toEqual([5])
  })
})
