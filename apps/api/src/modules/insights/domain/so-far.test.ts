import { describe, expect, it } from 'vitest'
import { shareOfDay } from './so-far.ts'

const at = (hour: number, minute = 0) => ({ hour, minute })
const evening = [12, 13, 19, 20, 21]

describe('how much of the trading day has passed', () => {
  it('runs from the first hour that usually sells to the end of the last', () => {
    // 12:00 to 22:00, so 17:00 is half way.
    expect(shareOfDay(evening, at(17), 4)).toBe(0.5)
    expect(shareOfDay(evening, at(14, 30), 4)).toBe(0.25)
  })

  it('is nothing before opening and everything after the last sale', () => {
    expect(shareOfDay(evening, at(9), 4)).toBe(0)
    expect(shareOfDay(evening, at(23, 30), 4)).toBe(1)
  })

  it('keeps the small hours with the night they belong to', () => {
    // 18:00 to 02:00: midnight is three quarters through.
    expect(shareOfDay([18, 23, 0, 1], at(0), 4)).toBe(0.75)
  })

  it('counts the whole day when nothing says when the venue trades', () => {
    expect(shareOfDay([], at(9), 4)).toBe(1)
  })
})
