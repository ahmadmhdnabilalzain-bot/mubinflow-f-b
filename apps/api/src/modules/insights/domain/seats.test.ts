import { describe, expect, it } from 'vitest'
import { median, shareFils, weakTables } from './seats.ts'

describe('what a seat earns', () => {
  it('shares a bill of pushed-together tables to the fils, money given back too', () => {
    expect(shareFils(1_000, 3)).toEqual([334, 333, 333])
    expect(shareFils(-1_000, 3)).toEqual([-334, -333, -333])
    expect(shareFils(900, 2)).toEqual([450, 450])
  })

  it('points out a table that earns under half the usual, once there are days enough', () => {
    expect(median([100, 300, 200, 400])).toBe(250)
    expect(weakTables([1_000, 900, 1_100, 300], 14)).toEqual([false, false, false, true])
    expect(weakTables([1_000, 900, 1_100, 300], 13)).toEqual([false, false, false, false])
    expect(weakTables([1_000, 100], 30)).toEqual([false, false])
  })
})
