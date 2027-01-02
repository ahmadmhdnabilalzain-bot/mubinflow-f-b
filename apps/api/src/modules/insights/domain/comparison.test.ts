import { describe, expect, it } from 'vitest'
import { quantile, rounded, spread } from './comparison.ts'

describe('comparing with similar venues', () => {
  it('says nothing under ten others', () => {
    expect(spread('discounts', Array(9).fill(100))).toBeNull()
    expect(spread('discounts', [...Array(9).fill(100), null])).toBeNull()
    expect(spread('discounts', Array(10).fill(100))).toEqual({ low: 100, middle: 100, high: 100 })
  })

  it('shows the middle half, rounded, and neither end', () => {
    const bills = [1_001, 2_000, 3_000, 4_000, 5_000, 6_000, 7_000, 8_000, 9_000, 99_999_999]
    expect(spread('avg_bill', bills)).toEqual({ low: 3_300, middle: 5_500, high: 7_800 })
    expect(rounded('food_cost', 3_274)).toBe(3_250)
    expect(quantile([1, 2, 3], 0.5)).toBe(2)
  })
})
