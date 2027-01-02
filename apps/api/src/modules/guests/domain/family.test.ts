import { describe, expect, it } from 'vitest'
import { ageOn, birthdayIn } from './family.ts'

const born = { birthYear: 2019, birthMonth: 3, birthDay: 15 }

describe('a child on the family card', () => {
  it('has the age they have on the day', () => {
    expect(ageOn('2027-03-14', born)).toBe(7)
    expect(ageOn('2027-03-15', born)).toBe(8)
    expect(ageOn('2027-03-01', { ...born, birthDay: null })).toBe(8)
    expect(ageOn('2027-02-28', { ...born, birthDay: null })).toBe(7)
  })
  it('has a birthday coming, if the day is known', () => {
    expect(birthdayIn('2027-03-15', born)).toBe(0)
    expect(birthdayIn('2027-03-14', born)).toBe(1)
    expect(birthdayIn('2027-03-16', born)).toBe(365)
    expect(birthdayIn('2027-01-01', { ...born, birthDay: null })).toBeNull()
    expect(birthdayIn('2027-02-28', { birthYear: 2020, birthMonth: 2, birthDay: 29 })).toBe(1)
  })
})
