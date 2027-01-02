import { describe, expect, it } from 'vitest'
import { addMonths, changeFils, chargeLines, pauseCredit, periodEnd } from './billing.ts'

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
  const branch = (venueTypes: string[]) => ({ id: 'b', name: 'B', nameAr: null, venueTypes })
  const price = [
    { code: 'restaurant', fils: 44_900 },
    { code: 'nightlife', fils: 49_900 },
  ]

  it('charges the night add-on only where there is a night', () => {
    const lines = chargeLines(price, [branch(['restaurant']), branch(['nightclub'])])
    expect(lines.map((l) => `${l.code} ${l.fils}`)).toEqual([
      'restaurant 44900',
      'restaurant 44900',
      'nightlife 49900',
    ])
  })

  it('charges an extra once when no branch is of its kind', () => {
    const catering = [{ code: 'catering', fils: 19_900 }]
    expect(chargeLines(catering, [branch(['restaurant']), branch(['restaurant'])])).toHaveLength(1)
    expect(
      chargeLines(catering, [branch(['catering']), branch(['food_truck']), branch(['bar'])]),
    ).toHaveLength(2)
    expect(chargeLines(catering, [])).toEqual([])
  })

  it('gives back the share of paused days, rounded to the fil, and never more than the period', () => {
    // Ten of thirty days at a quarter of the price.
    expect(pauseCredit(44_900, 10, 30, 25)).toBe(11_225)
    expect(pauseCredit(44_900, 90, 30, 25)).toBe(33_675)
    expect(pauseCredit(44_900, 0, 30, 25)).toBe(0)
  })

  it('settles a change of plan by the day', () => {
    expect(changeFils(19_900, 89_900, 365)).toBe(840_000)
    expect(changeFils(89_900, 19_900, 1)).toBe(-2_301)
    expect(changeFils(19_900, 19_900, 20)).toBe(0)
  })
})
