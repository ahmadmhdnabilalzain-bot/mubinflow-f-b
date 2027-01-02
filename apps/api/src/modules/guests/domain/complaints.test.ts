import { describe, expect, it } from 'vitest'
import { costOf, dueBy, isComplaint, isOverdue } from './complaints.ts'

describe('complaint rules', () => {
  it('counts three stars or fewer from our own guests, never a public review', () => {
    expect([1, 3, 4].map((r) => isComplaint(r, false))).toEqual([true, true, false])
    expect(isComplaint(1, true)).toBe(false)
  })
  it('is late only while nobody has dealt with it', () => {
    const due = dueBy(new Date('2027-01-01T20:00:00Z'), 24).toISOString()
    expect(due).toBe('2027-01-02T20:00:00.000Z')
    expect(isOverdue(due, null, new Date('2027-01-02T19:59:00Z'))).toBe(false)
    expect(isOverdue(due, null, new Date('2027-01-02T20:01:00Z'))).toBe(true)
    expect(isOverdue(due, '2027-01-02T10:00:00Z', new Date('2027-01-05T00:00:00Z'))).toBe(false)
    expect(isOverdue(null, null, new Date('2027-01-05T00:00:00Z'))).toBe(false)
  })
  it('adds credit and other costs', () => {
    expect(costOf(5_000, 1_250)).toBe(6_250)
    expect(costOf(null, null)).toBe(0)
  })
})
