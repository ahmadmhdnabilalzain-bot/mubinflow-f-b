import { describe, expect, it } from 'vitest'
import { isExpired, longestLasting, needsPersonInCharge, usualMonths } from './training.ts'

describe('certificates', () => {
  it('takes the one that lasts longest, and one without an end date lasts for ever', () => {
    const a = { expiresOn: '2027-03-01' }
    const b = { expiresOn: '2028-03-01' }
    const c = { expiresOn: null }
    expect(longestLasting([a, b])).toBe(b)
    expect(longestLasting([c, b])).toBe(c)
    expect(longestLasting([])).toBeNull()
  })

  it('counts the last day as still valid', () => {
    expect(isExpired('2027-03-01', '2027-03-01')).toBe(false)
    expect(isExpired('2027-03-01', '2027-03-02')).toBe(true)
    expect(isExpired(null, '2027-03-02')).toBe(false)
  })

  it('takes how long a course lasts, and who needs a person in charge, from the rule book', () => {
    expect(usualMonths()).toEqual(
      expect.arrayContaining([
        { course: 'basic_food_safety', months: 36 },
        { course: 'person_in_charge', months: 60 },
      ]),
    )
    expect(needsPersonInCharge('DXB')).toBe(true)
    expect(needsPersonInCharge('AUH')).toBe(false)
  })
})
