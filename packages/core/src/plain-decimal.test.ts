import { describe, expect, it } from 'vitest'
import { plainDecimal } from './money.ts'

describe('a number from a file', () => {
  it.each([
    ['15', '15'],
    ['1.5', '1.5'],
    ['1,5', '1.5'],
    ['12,50', '12.50'],
    ['0,75', '0.75'],
    ['1,500', '1500'],
    ['1,250.50', '1250.50'],
    ['1,000,000', '1000000'],
    ['12٫5', '12.5'],
  ])('reads %s as %s', (written, meant) => {
    expect(plainDecimal(written)).toBe(meant)
  })

  it.each(['1.250,50', '0,500', '1,2345', '12,34,5', '1.2.3', 'twelve', ''])('refuses %s', (written) => {
    expect(plainDecimal(written)).toBeNull()
  })
})
