import { describe, expect, it } from 'vitest'
import { specialPrice } from './special.ts'

describe('the price of a special', () => {
  it('is a fifth off, rounded up to half a dirham', () => {
    expect(specialPrice(4_500, 900)).toBe(3_600)
    expect(specialPrice(2_100, 100)).toBe(1_700)
  })

  it('never goes below twice the cost, nor above the usual price', () => {
    expect(specialPrice(4_500, 2_010)).toBe(4_050)
    expect(specialPrice(4_500, 3_000)).toBe(4_500)
  })
})
