import { describe, expect, it } from 'vitest'
import { journeyOf } from './journey.ts'

describe('the first three weeks', () => {
  it('is on the way until the third visit or the last day', () => {
    expect(journeyOf([], '2027-01-10')).toBeNull()
    expect(journeyOf(['2027-01-01'], '2027-01-05')).toMatchObject({
      state: 'on_the_way',
      visits: 1,
      daysLeft: 18,
    })
    // The twenty-first day after the first visit still counts, the next one does not.
    expect(journeyOf(['2027-01-01', '2027-01-08'], '2027-01-22')).toMatchObject({
      state: 'on_the_way',
      daysLeft: 1,
    })
    expect(journeyOf(['2027-01-01', '2027-01-08'], '2027-01-23')).toMatchObject({
      state: 'missed',
      daysLeft: 0,
    })
    expect(journeyOf(['2027-01-01', '2027-01-08', '2027-01-22'], '2027-03-01')?.state).toBe('made_it')
    expect(journeyOf(['2027-01-01', '2027-01-08', '2027-01-23'], '2027-03-01')).toMatchObject({
      state: 'missed',
      visits: 2,
    })
  })
  it('counts two bills on one day as one visit', () => {
    expect(journeyOf(['2027-01-01', '2027-01-01', '2027-01-02'], '2027-01-03')?.visits).toBe(2)
  })
})
