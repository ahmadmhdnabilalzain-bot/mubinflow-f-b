import { describe, expect, it } from 'vitest'
import { basketsFried } from './oil.ts'

describe('baskets counted from portions sold', () => {
  it('rounds up, and shares between the fryers in use', () => {
    expect(basketsFried(0, 2, 1)).toBe(0)
    expect(basketsFried(5_000, 2, 1)).toBe(3)
    expect(basketsFried(40_000, 2, 2)).toBe(10)
    expect(basketsFried(1_000, 4, 0)).toBe(1)
  })
})
