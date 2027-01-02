import { addDays } from '@mubinflow/core'
import { describe, expect, it } from 'vitest'
import { shareCost } from './cost.ts'
import { averageMiss, type DayHistory, estimate } from './forecast.ts'
import { monthBefore, previousRange } from './periods.ts'

describe('periods', () => {
  const week = { from: '2027-01-08', to: '2027-01-14' }

  it('keeps the weekdays together for week and year', () => {
    expect(previousRange(week, 'week')).toEqual({ from: '2027-01-01', to: '2027-01-07' })
    expect(previousRange(week, 'year')).toEqual({ from: '2026-01-09', to: '2026-01-15' })
    expect(previousRange(week, 'none')).toBeNull()
  })

  it('goes back one calendar month and stops at the end of a short one', () => {
    expect(monthBefore('2027-03-31')).toBe('2027-02-28')
    expect(monthBefore('2027-01-15')).toBe('2026-12-15')
  })

  it('sets the tenth night of Ramadan beside the tenth night of the Ramadan before', () => {
    // Ramadan 2027 starts on 8 February, 2026 on 18 February: 355 days apart.
    const tenth = { from: '2027-02-17', to: '2027-02-17' }
    expect(previousRange(tenth, 'ramadan')).toEqual({ from: '2026-02-27', to: '2026-02-27' })
  })

  it('sets a holiday beside the same holiday a year before', () => {
    const holidays = [
      { date: '2026-03-19', name: 'Eid Al Fitr' },
      { date: '2026-03-20', name: 'Eid Al Fitr' },
      { date: '2027-03-09', name: 'Eid Al Fitr' },
      { date: '2027-03-10', name: 'Eid Al Fitr' },
    ]
    // The eve and the first two days of Eid 2027 beside those of 2026, 355 days earlier.
    expect(previousRange({ from: '2027-03-08', to: '2027-03-10' }, 'holiday', [], holidays)).toEqual({
      from: '2026-03-18',
      to: '2026-03-20',
    })
    expect(previousRange({ from: '2027-04-01', to: '2027-04-02' }, 'holiday', [], holidays)).toBeNull()
  })

  it('has nothing to compare with before the first known Ramadan', () => {
    expect(previousRange({ from: '2026-03-01', to: '2026-03-02' }, 'ramadan')).toBeNull()
  })
})

describe('cost of a shared dish', () => {
  it('splits by quantity without losing a fils', () => {
    expect(shareCost(1_001, [500, 500])).toEqual([501, 500])
    expect(shareCost(900, [1_000, 2_000])).toEqual([300, 600])
    expect(shareCost(900, [])).toEqual([])
    expect(shareCost(900, [0])).toEqual([0])
  })
})

const day = (date: string, fils: number, hours: [number, number][] = [[19, fils]]): [string, DayHistory] => [
  date,
  { date, salesFils: fils, hours: new Map(hours) },
]

describe('forecast', () => {
  it('weighs the same weekday, newest most', () => {
    const history = new Map([day('2027-01-01', 300), day('2026-12-25', 100)])
    // (300*2 + 100*1) / 3
    expect(estimate('2027-01-08', history)).toMatchObject({ salesFils: 233, basedOn: 2, special: null })
  })

  it('does not learn an ordinary Friday from a Ramadan one', () => {
    const history = new Map([day(addDays('2027-02-12', -7), 900), day('2027-01-08', 500)])
    // 5 February is before Ramadan (8 February), 12 February is inside it.
    expect(estimate('2027-02-12', history)).toMatchObject({ basedOn: 0, salesFils: 0, special: 'ramadan' })
    expect(estimate('2027-01-15', history)).toMatchObject({ salesFils: 500, basedOn: 1 })
  })

  it('looks at earlier holidays for a holiday', () => {
    const holidays = new Set(['2026-12-02', '2027-12-02'])
    const history = new Map([day('2026-12-02', 1_000), day('2027-11-25', 200)])
    expect(estimate('2027-12-02', history, holidays)).toMatchObject({ salesFils: 1_000, special: 'holiday' })
  })

  it('judges itself only on days with sales', () => {
    expect(
      averageMiss([
        { expectedFils: 110, actualFils: 100 },
        { expectedFils: 80, actualFils: 100 },
        { expectedFils: 50, actualFils: 0 },
      ]),
    ).toBe(1_500)
    expect(averageMiss([])).toBeNull()
  })
})
