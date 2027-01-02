import { describe, expect, it } from 'vitest'
import { usableShare } from './yield.ts'

describe('the usable share from weighings', () => {
  it('is what came out of all that went in, so that a big box counts for more', () => {
    expect(usableShare([{ inQty: 2_000_000, outQty: 900_000 }])).toBe(4_500)
    expect(
      usableShare([
        { inQty: 1_000_000, outQty: 500_000 },
        { inQty: 9_000_000, outQty: 3_600_000 },
      ]),
    ).toBe(4_100)
    expect(usableShare([{ inQty: 3, outQty: 1 }])).toBe(3_333)
  })

  it('stays within what an ingredient accepts, and says nothing without weighings', () => {
    expect(usableShare([])).toBeNull()
    expect(usableShare([{ inQty: 1_000_000, outQty: 1 }])).toBe(100)
  })
})
