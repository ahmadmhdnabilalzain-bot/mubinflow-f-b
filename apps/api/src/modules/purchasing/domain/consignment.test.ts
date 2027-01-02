import { describe, expect, it } from 'vitest'
import { rebateEarned, splitUsed } from './consignment.ts'

const left = (supplierId: string, outstandingQty: number, since: string) => ({
  supplierId,
  outstandingQty,
  since,
})

describe('goods on consignment', () => {
  it('counts as used only what is no longer on the shelf, from whoever came first', () => {
    const both = [left('b', 6_000, '2027-01-02'), left('a', 10_000, '2027-01-01')]
    expect(splitUsed(20_000, both).map((l) => [l.supplierId, l.usedQty, l.heldQty])).toEqual([
      ['a', 0, 10_000],
      ['b', 0, 6_000],
    ])
    expect(splitUsed(4_000, both).map((l) => [l.supplierId, l.usedQty])).toEqual([
      ['a', 10_000],
      ['b', 2_000],
    ])
    // A shelf counted below nothing cannot use more than was left.
    expect(splitUsed(-5_000, [left('a', 10_000, '2027-01-01')])[0]).toMatchObject({ usedQty: 10_000 })
  })

  it('earns a rebate only from the agreed amount of purchases on', () => {
    expect(rebateEarned(99_999, 300, 100_000)).toBe(0)
    expect(rebateEarned(200_000, 300, 100_000)).toBe(6_000)
    expect(rebateEarned(-5_000, 300, 0)).toBe(0)
  })
})
