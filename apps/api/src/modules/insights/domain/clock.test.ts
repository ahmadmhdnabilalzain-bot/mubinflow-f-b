import { describe, expect, it } from 'vitest'
import { clockText, expectedMinute } from './clock.ts'

const usual = [
  { hour: 12, usualFils: 6_000 },
  { hour: 20, usualFils: 12_000 },
  { hour: 0, usualFils: 3_000 },
]

describe('the break-even clock', () => {
  it('finds the moment within the hour that brings the rest', () => {
    // At noon 6,000 comes in the first hour and 12,000 at eight: 9,000 is reached a quarter past eight.
    expect(expectedMinute(usual, 4, { hour: 12, minute: 0 }, 9_000)).toBe(20 * 60 + 15)
  })

  it('counts only what is left of the hour we are in', () => {
    // Half of the noon hour is gone: 3,000 of it is left.
    expect(expectedMinute(usual, 4, { hour: 12, minute: 30 }, 3_000)).toBe(13 * 60)
    expect(expectedMinute(usual, 4, { hour: 12, minute: 30 }, 5_000)).toBe(20 * 60 + 10)
  })

  it('puts the small hours after the evening, as the business day does', () => {
    expect(expectedMinute(usual, 4, { hour: 21, minute: 0 }, 1_500)).toBe(24 * 60 + 30)
    expect(clockText(24 * 60 + 30)).toBe('00:30')
  })

  it('says nothing when a usual rest of the day would not be enough', () => {
    expect(expectedMinute(usual, 4, { hour: 21, minute: 0 }, 5_000)).toBeNull()
    expect(expectedMinute([], 4, { hour: 9, minute: 0 }, 1)).toBeNull()
  })

  it('writes the time to the five minutes', () => {
    expect(clockText(19 * 60 + 41)).toBe('19:45')
  })
})
