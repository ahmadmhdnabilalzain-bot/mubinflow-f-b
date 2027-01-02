import { describe, expect, it } from 'vitest'
import { guessMatches } from './columns.ts'

describe('guessing which heading is which', () => {
  it('reads a Loyverse item file', () => {
    const headings = ['Handle', 'SKU', 'Name', 'Category', 'Default price', 'Barcode']
    expect(guessMatches('menu', headings, {})).toEqual({ sku: 1, name: 2, section: 3, price: 4, barcode: 5 })
  })

  it('reads Arabic headings and uses each heading once', () => {
    expect(guessMatches('gift_cards', ['رقم البطاقة', 'الرصيد'], {})).toEqual({ code: 0, balance: 1 })
    expect(guessMatches('ingredients', ['Name', 'Unit', 'Cost', 'Qty'], {})).toEqual({
      name: 0,
      unit: 1,
      openingPrice: 2,
      openingQty: 3,
    })
  })
})
