import { StrainLimits } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { describe, expect, it } from 'vitest'
import { strain, type WorkedStretch } from './strain.ts'

const limits = StrainLimits.parse({})
const day = (n: number, from: number, to: number): WorkedStretch => ({
  day: addDays('2027-03-01', n),
  fromMinute: from * 60,
  toMinute: to * 60,
  workedMinutes: (to - from) * 60,
})

describe('too much work', () => {
  it('counts nights past midnight, rests shorter than the venue’s figure and the longest seven days', () => {
    // Closes at 02:00 and opens at 10:00 again: eight hours off.
    const days = [day(0, 16, 26), day(1, 10, 20), day(2, 16, 26), day(3, 10, 20)]
    expect(strain(days, limits)).toMatchObject({
      lateNights: 2,
      shortRests: 2,
      shortestRestMinutes: 8 * 60,
      maxWeekMinutes: 40 * 60,
      flags: ['short_rest'],
    })
  })

  it('flags late nights and long weeks, and leaves an ordinary month alone', () => {
    const nights = Array.from({ length: 10 }, (_, i) => day(i * 2, 17, 25))
    expect(strain(nights, limits).flags).toEqual(['late_nights'])
    const long = Array.from({ length: 6 }, (_, i) => day(i, 10, 20))
    expect(strain(long, limits).flags).toEqual(['long_week'])
    expect(strain([day(0, 9, 17), day(1, 9, 17)], limits).flags).toEqual([])
    expect(strain([], limits)).toMatchObject({ flags: [], shortestRestMinutes: null, maxWeekMinutes: 0 })
  })

  it('takes a late hour before midnight as it is written', () => {
    expect(strain([day(0, 15, 23.5)], { ...limits, lateAfter: '23:00', lateNights: 1 }).flags).toEqual([
      'late_nights',
    ])
  })
})
