import { describe, expect, it } from 'vitest'
import { fillBp, type Served, score } from './supplier-watch.ts'

const served = (change: Partial<Served> = {}): Served => ({
  dueFils: 10_000,
  arrivedFils: 10_000,
  dated: 4,
  late: 0,
  lines: 5,
  refused: 0,
  priceRiseBp: 0,
  ...change,
})

describe('the score of a supplier', () => {
  it('is 100 when everything came, on time, fit to take, at the same price', () => {
    expect(score(served())).toBe(100)
  })

  it('takes points for each fault in its share', () => {
    expect(score(served({ arrivedFils: 5_000 }))).toBe(80)
    expect(score(served({ late: 2 }))).toBe(85)
    expect(score(served({ refused: 5 }))).toBe(90)
    expect(score(served({ priceRiseBp: 1_000 }))).toBe(90)
    expect(score(served({ priceRiseBp: 9_000 }))).toBe(80)
  })

  it('does not reward a price that fell, and says nothing about a supplier with no history', () => {
    expect(score(served({ priceRiseBp: -500 }))).toBe(100)
    expect(score(served({ dueFils: 0, arrivedFils: 0, dated: 0, late: 0, lines: 0 }))).toBeNull()
    expect(fillBp(served({ dueFils: 0 }))).toBeNull()
  })
})
