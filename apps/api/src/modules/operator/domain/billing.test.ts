import { describe, expect, it } from 'vitest'
import { addMonths, chargeLines, periodEnd } from './billing.ts'

describe('periods', () => {
  it('keeps the day of the month, and the last day when there is none', () => {
    expect(addMonths('2027-01-15', 1)).toBe('2027-02-15')
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2027-12-01', 1)).toBe('2028-01-01')
    expect(periodEnd('2027-01-01', 'month')).toBe('2027-01-31')
    expect(periodEnd('2027-02-01', 'month')).toBe('2027-02-28')
    expect(periodEnd('2027-03-01', 'year')).toBe('2028-02-29')
  })
})

describe('what a period costs', () => {
  const branch = (venueTypes: string[], paused = false) => ({
    id: 'b',
    name: 'B',
    nameAr: null,
    venueTypes,
    paused,
  })
  const price = [
    { code: 'restaurant', fils: 44_900 },
    { code: 'nightlife', fils: 49_900 },
  ]

  it('charges the night add-on only where there is a night', () => {
    const lines = chargeLines(price, [branch(['restaurant']), branch(['nightclub'])], 25)
    expect(lines.map((l) => `${l.code} ${l.fils}`)).toEqual([
      'restaurant 44900',
      'restaurant 44900',
      'nightlife 49900',
    ])
  })

  it('charges a paused branch its share, rounded to the fil, and nothing for nothing', () => {
    expect(chargeLines(price, [branch(['bar'], true)], 25).map((l) => l.fils)).toEqual([11_225, 12_475])
    expect(chargeLines(price, [branch(['bar'], true)], 0)).toEqual([])
    expect(chargeLines([{ code: 'start', fils: 19_999 }], [branch([], true)], 25).map((l) => l.fils)).toEqual(
      [5_000],
    )
  })
})
