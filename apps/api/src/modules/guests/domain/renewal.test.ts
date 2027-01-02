import { describe, expect, it } from 'vitest'
import { askDays, askDue, graceOver } from './subscriptions.ts'

describe('asking for a plan month', () => {
  it('asks three days before, on the last day and halfway through the grace', () => {
    expect(askDays(5)).toEqual([-3, 0, 3])
    expect(askDays(0)).toEqual([-3, 0, 1])
  })

  it('sends one message at a time, however late the job runs', () => {
    expect(askDue('2027-01-27', '2027-01-31', 5, 0)).toBe(false)
    expect(askDue('2027-02-20', '2027-01-31', 5, 0)).toBe(true)
    expect(askDue('2027-02-20', '2027-01-31', 5, 3)).toBe(false)
  })

  it('counts the grace days after the last day of the month', () => {
    expect(graceOver('2027-02-05', '2027-01-31', 5)).toBe(false)
    expect(graceOver('2027-02-06', '2027-01-31', 5)).toBe(true)
  })
})
