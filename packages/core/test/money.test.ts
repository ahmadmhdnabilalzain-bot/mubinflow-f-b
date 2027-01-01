import { describe, expect, it } from 'vitest'
import { allocate, formatAed, parseAed, roundToCoin, splitEqually } from '../src/index.ts'

describe('money', () => {
  it('parses and prints dirhams without floating point', () => {
    expect(parseAed('12')).toBe(1200)
    expect(parseAed('12.5')).toBe(1250)
    expect(parseAed('0.07')).toBe(7)
    expect(parseAed('-3.20')).toBe(-320)
    expect(() => parseAed('1.234')).toThrow()
    expect(formatAed(123456)).toBe('1234.56')
    expect(formatAed(-5)).toBe('-0.05')
  })

  it('splits a bill so the parts always add up', () => {
    expect(splitEqually(10000, 3)).toEqual([3334, 3333, 3333])
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(allocate(-100, [1, 2])).toEqual([-33, -67])
    expect(allocate(7, [0, 0])).toEqual([4, 3])
    for (let total = 0; total < 500; total += 7) {
      const parts = allocate(total, [3, 0, 11, 5])
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total)
      expect(parts[1]).toBe(0)
    }
  })

  it('rounds cash to the nearest 25 fils', () => {
    expect(roundToCoin(1012)).toEqual({ payable: 1000, rounding: -12 })
    expect(roundToCoin(1013)).toEqual({ payable: 1025, rounding: 12 })
  })
})
