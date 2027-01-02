import { describe, expect, it } from 'vitest'
import { branchPrice, priceBand } from './branch.ts'

const tenth = { priceBandBp: 1000, mayHide: false }

describe('the price of a branch', () => {
  it('stays inside the room head office gives, also after the company price moved', () => {
    expect(priceBand(4500, tenth)).toEqual({ minFils: 4050, maxFils: 4950 })
    expect(branchPrice(4500, 4800, tenth)).toBe(4800)
    expect(branchPrice(4000, 4800, tenth)).toBe(4400)
    expect(branchPrice(6000, 4800, tenth)).toBe(5400)
  })

  it('is the company price without one of its own, or without any room', () => {
    expect(branchPrice(4500, null, tenth)).toBe(4500)
    expect(branchPrice(4500, 4800, { priceBandBp: 0, mayHide: true })).toBe(4500)
  })
})
