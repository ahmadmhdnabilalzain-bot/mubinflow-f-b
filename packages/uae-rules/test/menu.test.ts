import { describe, expect, it } from 'vitest'
import { alcoholMinAge, menuRules, startsLater } from '../src/index.ts'

const needs = (emirate: 'AUH' | 'DXB' | 'SHJ', day: string, insideHotel = false) =>
  menuRules({ emirate, insideHotel }, day).map((r) => r.requirement)

describe('menu rules', () => {
  it('asks Dubai for Arabic and allergens, and Abu Dhabi for calories from 1 June 2027', () => {
    expect(needs('DXB', '2027-07-01')).toEqual(expect.arrayContaining(['arabic_names', 'allergens_marked']))
    expect(needs('DXB', '2027-07-01')).not.toContain('calories')
    expect(needs('AUH', '2027-05-31')).not.toContain('calories')
    expect(needs('AUH', '2027-06-01')).toContain('calories')
    expect(startsLater('calories', 'AUH', '2027-01-01')).toBe('2027-06-01')
    expect(startsLater('calories', 'AUH', '2027-06-01')).toBeUndefined()
  })

  it('keeps alcohol out of Sharjah and asks hotel outlets in Abu Dhabi for a healthy choice', () => {
    expect(needs('SHJ', '2027-01-01')).toContain('no_alcohol')
    expect(needs('AUH', '2027-01-01', true)).toContain('healthy_option')
    expect(needs('AUH', '2027-01-01')).not.toContain('healthy_option')
    // RAK is only reported to allow 18 (research file 02, A2): 21 until the official circular is seen.
    expect(alcoholMinAge('RAK')).toBe(21)
    expect(alcoholMinAge('DXB')).toBe(21)
  })
})

describe('Abu Dhabi exemptions', () => {
  const needs = (branch: Partial<Parameters<typeof menuRules>[0]>, day: string, requirement: string) =>
    menuRules({ emirate: 'AUH', insideHotel: false, ...branch }, day).some(
      (r) => r.requirement === requirement,
    )

  it('lets an outlet open less than six months off calories', () => {
    expect(needs({ openedOn: '2027-03-15' }, '2027-09-14', 'calories')).toBe(false)
    expect(needs({ openedOn: '2027-03-15' }, '2027-09-15', 'calories')).toBe(true)
    expect(needs({}, '2027-09-14', 'calories')).toBe(true)
  })

  it('asks for a healthy option by the tourism licence, not by the hotel', () => {
    expect(needs({ insideHotel: false, tourismLicensed: true }, '2027-01-01', 'healthy_option')).toBe(true)
    expect(needs({ insideHotel: true, tourismLicensed: false }, '2027-01-01', 'healthy_option')).toBe(false)
    expect(needs({ insideHotel: true }, '2027-01-01', 'healthy_option')).toBe(true)
  })
})
