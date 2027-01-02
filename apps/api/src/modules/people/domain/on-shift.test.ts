import { describe, expect, it } from 'vitest'
import { coversNow } from './on-shift.ts'

// Times are the UAE's, four hours ahead.
const at = (time: string) => new Date(`2027-01-05T${time}:00+04:00`)
const shift = (day: string, from: string, to: string) => ({ day, from, to })

describe('whether somebody is at work', () => {
  it('is yes within a published shift, and no before or after it', () => {
    const day = [shift('2027-01-05', '10:00', '18:00')]
    expect(coversNow(day, at('10:00'))).toBe(true)
    expect(coversNow(day, at('17:59'))).toBe(true)
    expect(coversNow(day, at('09:59'))).toBe(false)
    expect(coversNow(day, at('18:00'))).toBe(false)
  })

  it('follows a night shift past midnight', () => {
    const night = [shift('2027-01-04', '18:00', '02:00')]
    expect(coversNow(night, at('01:30'))).toBe(true)
    expect(coversNow(night, at('02:00'))).toBe(false)
    expect(coversNow(night, at('19:00'))).toBe(false)
  })
})
