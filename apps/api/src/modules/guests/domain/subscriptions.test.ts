import { describe, expect, it } from 'vitest'
import { expiryDay } from './loyalty.ts'
import { daysBetween, laterDay, periodOf, renewable } from './subscriptions.ts'

describe('a month of a subscription', () => {
  it('runs one month with both ends, whatever the month', () => {
    expect(periodOf('2027-01-01', expiryDay)).toEqual({ start: '2027-01-01', end: '2027-01-31' })
    expect(periodOf('2027-02-01', expiryDay)).toEqual({ start: '2027-02-01', end: '2027-02-28' })
    expect(periodOf('2027-01-31', expiryDay)).toEqual({ start: '2027-01-31', end: '2027-02-27' })
  })

  it('can be paid again in its last week, and counts days across months', () => {
    expect(renewable('2027-01-31', '2027-01-23')).toBe(false)
    expect(renewable('2027-01-31', '2027-01-24')).toBe(true)
    expect(daysBetween('2027-01-11', '2027-01-31')).toBe(20)
    expect(laterDay('2027-02-01', '2027-01-31')).toBe('2027-02-01')
  })
})
