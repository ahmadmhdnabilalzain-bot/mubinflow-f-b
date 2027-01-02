import { describe, expect, it } from 'vitest'
import { compareBranches } from './branches.ts'

const branch = (branchId: string, changes: object = {}) => ({
  branchId,
  tradingDays: 10,
  bills: 500,
  netFils: 2_000_000,
  costFils: 600_000,
  discountFils: 0,
  voidFils: 0,
  ...changes,
})

describe('branches side by side', () => {
  it('splits the gap in sales into fewer orders and smaller bills, which add up to it', () => {
    const { leaderId, branches } = compareBranches([
      branch('marina'),
      branch('deira', { bills: 300, netFils: 900_000, costFils: 270_000 }),
    ])
    expect(leaderId).toBe('marina')
    const deira = branches[1]
    expect(deira?.gapFils).toBe(110_000)
    expect(deira?.causes).toEqual([
      { cause: 'orders', filsPerDay: 80_000 },
      { cause: 'bill', filsPerDay: 30_000 },
    ])
  })

  it('names dearer ingredients and more discounts as money a day', () => {
    const { branches } = compareBranches([
      branch('marina'),
      branch('deira', { netFils: 1_900_000, costFils: 760_000, discountFils: 95_000 }),
    ])
    expect(branches[1]?.causes).toEqual(
      expect.arrayContaining([
        { cause: 'food_cost', filsPerDay: 19_000 },
        { cause: 'discounts', filsPerDay: 9_500 },
      ]),
    )
  })

  it('judges nobody on less than a week', () => {
    const { leaderId, branches } = compareBranches([branch('marina'), branch('new', { tradingDays: 3 })])
    expect(leaderId).toBeNull()
    expect(branches.every((b) => b.causes.length === 0)).toBe(true)
  })
})
