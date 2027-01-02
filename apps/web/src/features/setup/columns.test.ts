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

// The headings these two publish in their help pages, as far as they could be read (docs/research/05-importers.md).
describe('a file from a named system needs no matching by hand', () => {
  const matched = (kind: Parameters<typeof guessMatches>[0], headings: string[]) => {
    const found = guessMatches(kind, headings, {})
    return Object.fromEntries(Object.entries(found).map(([key, at]) => [key, headings[at]]))
  }

  it('a Loyverse item file as a menu and as stock', () => {
    const headings = [
      'Handle',
      'SKU',
      'Name',
      'Category',
      'Cost',
      'Price',
      'Track stock',
      'In stock',
      'Low stock',
    ]
    expect(matched('menu', headings)).toMatchObject({
      sku: 'SKU',
      name: 'Name',
      section: 'Category',
      price: 'Price',
    })
    expect(matched('ingredients', headings)).toMatchObject({
      name: 'Name',
      openingPrice: 'Cost',
      openingQty: 'In stock',
      reorderLevel: 'Low stock',
    })
  })

  it('a Foodics product file', () => {
    const headings = [
      'name',
      'sku',
      'category_reference',
      'price',
      'cost',
      'barcode',
      'description',
      'calories',
    ]
    expect(matched('menu', headings)).toMatchObject({
      name: 'name',
      sku: 'sku',
      price: 'price',
      barcode: 'barcode',
      description: 'description',
      calories: 'calories',
    })
  })
})
