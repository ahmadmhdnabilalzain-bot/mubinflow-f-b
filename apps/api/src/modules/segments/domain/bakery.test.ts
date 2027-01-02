import { describe, expect, it } from 'vitest'
import { lineAmount, productionList } from './bakery.ts'

describe('bakery', () => {
  it('prices portions by the piece and weighed things by the kilo', () => {
    expect(lineAmount(2_500, 3_000, false)).toBe(7_500)
    // 250 g of sweets at AED 80 a kilo.
    expect(lineAmount(8_000, 250_000, true)).toBe(2_000)
    expect(lineAmount(9_999, 333_000, true)).toBe(3_330)
  })

  it('adds up what to make and keeps each order’s note once', () => {
    const line = (menuItemId: string, qty: number) => ({
      menuItemId,
      name: menuItemId,
      nameAr: null,
      qty,
      byWeight: false,
    })
    const rows = productionList([
      { orderNumber: 1, note: 'Blue writing', lines: [line('cake', 1_000), line('cake', 1_000)] },
      { orderNumber: 2, note: null, lines: [line('cake', 2_000), line('bread', 5_000)] },
    ])
    expect(rows.map((r) => [r.name, r.qty, r.notes.length])).toEqual([
      ['bread', 5_000, 0],
      ['cake', 4_000, 1],
    ])
  })
})
