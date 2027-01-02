import { describe, expect, it } from 'vitest'
import { shareOverhead } from './net-profit.ts'

describe('full net profit per dish', () => {
  it('shares the other costs by sales, to the fils of the books', () => {
    const dishes = [
      { netFils: 1_000, costFils: 300 },
      { netFils: 2_000, costFils: 700 },
      { netFils: 0, costFils: 0 },
    ]
    // 3000 sold, 1000 of ingredients, 500 left: 1500 of other costs.
    const shares = shareOverhead(dishes, 500)
    expect(shares).toEqual([500, 1_000, 0])
    const uneven = shareOverhead(dishes, 501)
    expect(uneven.reduce((a, b) => a + b, 0)).toBe(1_499)
  })

  it('shares nothing when nothing was sold', () => {
    expect(shareOverhead([{ netFils: 0, costFils: 50 }], -900)).toEqual([0])
  })
})
