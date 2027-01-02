import { describe, expect, it } from 'vitest'
import { monthFees, transferValue } from './groups.ts'

describe('groups', () => {
  it('takes the share of net sales, and at least the minimum franchise fee', () => {
    const terms = { royaltyBp: 600, marketingBp: 200, minimumFils: 500_000 }
    expect(monthFees(20_000_000, terms)).toEqual({ royaltyFils: 1_200_000, marketingFils: 400_000 })
    expect(monthFees(1_000_000, terms)).toEqual({ royaltyFils: 500_000, marketingFils: 20_000 })
    // More credited than sold: no negative marketing fee.
    expect(monthFees(-50, terms)).toEqual({ royaltyFils: 500_000, marketingFils: 0 })
  })

  it('values what went, not what was asked', () => {
    expect(transferValue([{ qty: 5_000, sentQty: 4_500, priceFils: 1_000 }])).toBe(4_500)
    expect(transferValue([{ qty: 5_000, sentQty: null, priceFils: 333 }])).toBe(1_665)
  })
})
