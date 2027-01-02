import { describe, expect, it } from 'vitest'
import { suggestionFor } from './suggestions.ts'

const dish = { priceFils: 4_200, netPriceFils: 4_000, costFils: 1_500, targetPriceFils: 5_250, qty: 100_000 }

describe('suggested actions', () => {
  it('raises a price by no more than fifteen percent, in half dirhams', () => {
    // 15% of 42.00 is 48.30, so 48.00.
    expect(suggestionFor(dish)).toEqual({ kind: 'raise_price', newPriceFils: 4_800, worthFils: 57_143 })
  })

  it('stops at the target price when that is nearer', () => {
    expect(suggestionFor({ ...dish, targetPriceFils: 4_720 })).toMatchObject({ newPriceFils: 4_750 })
  })

  it('leaves alone a dish near its target and one that hardly sells', () => {
    expect(suggestionFor({ ...dish, targetPriceFils: 4_400 })).toBeNull()
    expect(suggestionFor({ ...dish, qty: 9_000 })).toBeNull()
  })

  it('proposes taking off a dish that would still lose money', () => {
    expect(suggestionFor({ ...dish, costFils: 6_000, targetPriceFils: 21_000 })).toEqual({
      kind: 'take_off',
      newPriceFils: null,
      worthFils: 200_000,
    })
  })
})
