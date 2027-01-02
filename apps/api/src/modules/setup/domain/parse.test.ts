import { describe, expect, it } from 'vitest'
import { readDate, readNumber, readRole, readUnit } from './parse.ts'
import { sampleDishes } from './samples.ts'

describe('reading a spreadsheet cell', () => {
  it('reads money and quantities as people type them', () => {
    expect(readNumber('AED 1,250.50')).toBe(1250.5)
    expect(readNumber('١٢٫٥')).toBe(12.5)
    expect(readNumber('  ')).toBeUndefined()
    expect(readNumber('about 5')).toBeNaN()
    expect(readNumber('1.2.3')).toBeNaN()
  })

  it('reads dates day first, and refuses days that do not exist', () => {
    expect(readDate('31/12/2027')).toBe('2027-12-31')
    expect(readDate('2027-1-5')).toBe('2027-01-05')
    expect(readDate('31/02/2027')).toBeNull()
    expect(readDate('next week')).toBeNull()
    expect(readDate('')).toBeUndefined()
  })

  it('knows units and job titles in both languages, and makes nobody an owner', () => {
    expect([readUnit('Kgs'), readUnit('ltr'), readUnit('حبة'), readUnit('box')]).toEqual([
      'kg',
      'l',
      'pc',
      undefined,
    ])
    expect([readRole('Barista'), readRole('نادل'), readRole('Owner')]).toEqual([
      'kitchen',
      'waiter',
      undefined,
    ])
  })
})

describe('sample menus', () => {
  const venue = { alcoholLicensed: false, shishaLicensed: false }
  it('never offers what the licences do not allow', () => {
    const bar = sampleDishes({ ...venue, venueTypes: ['bar'] })
    expect(bar.dishes.some((d) => d.containsAlcohol || d.type === 'alcohol')).toBe(false)
    expect(bar.dishes.length).toBeGreaterThan(5)
    const lounge = sampleDishes({ ...venue, venueTypes: ['shisha'] })
    expect(lounge.dishes.some((d) => d.type === 'shisha')).toBe(false)
  })
  it('offers them with the licences', () => {
    const lounge = sampleDishes({ venueTypes: ['lounge'], alcoholLicensed: true, shishaLicensed: true })
    expect(new Set(lounge.dishes.map((d) => d.type))).toContain('shisha')
    expect(lounge.dishes.some((d) => d.containsAlcohol)).toBe(true)
  })
})
