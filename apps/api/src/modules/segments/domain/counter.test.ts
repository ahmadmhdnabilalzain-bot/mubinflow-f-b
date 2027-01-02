import { describe, expect, it } from 'vitest'
import { childPrice, mealTake } from './counter.ts'

describe('buffet children', () => {
  it('eat free under the limit and pay the child price up to and including the other', () => {
    const rules = { freeUnder: 4, childUpTo: 11 }
    expect([3, 4, 11, 12].map((n) => childPrice(n, rules))).toEqual(['free', 'child', 'child', 'adult'])
  })
})

describe('meal plans', () => {
  it('never take more than the balance, the limit of the day or the bill', () => {
    const base = { openFils: 3_000, balanceFils: 2_000, dailyLimitFils: 2_500, takenTodayFils: 1_000 }
    expect(mealTake({ ...base, kind: 'prepaid' })).toBe(1_500)
    expect(mealTake({ ...base, kind: 'company' })).toBe(1_500)
    expect(mealTake({ ...base, kind: 'company', dailyLimitFils: null })).toBe(3_000)
    expect(mealTake({ ...base, kind: 'prepaid', balanceFils: -5, dailyLimitFils: null })).toBe(0)
  })
})
