import { describe, expect, it } from 'vitest'
import { unitPriceSold } from '../src/line-price.ts'

describe('the unit price on paper', () => {
  it('holds size and extras, so that quantity times price gives the line', () => {
    const line = {
      soldBy: 'portion' as const,
      unitPriceFils: 2_200,
      options: [
        { priceFils: 500, qty: 1 },
        { priceFils: 200, qty: 2 },
      ],
    }
    expect(unitPriceSold(line)).toBe(3_100)
  })

  it('leaves a price by weight as it is', () => {
    expect(unitPriceSold({ soldBy: 'weight', unitPriceFils: 9_000, options: [] })).toBe(9_000)
  })
})
