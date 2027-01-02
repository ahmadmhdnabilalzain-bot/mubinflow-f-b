import { addDays } from '@mubinflow/core'
import { describe, expect, it } from 'vitest'
import type { DayHistory } from './forecast.ts'
import { effectOf, liftOn, sheetDate, type TownEvent } from './town.ts'

/** Every Friday from January sells 100, but the Fridays named sell what is said. */
function fridays(special: Record<string, number>): Map<string, DayHistory> {
  const out = new Map<string, DayHistory>()
  for (let day = '2027-01-01'; day <= '2027-04-30'; day = addDays(day, 7)) {
    out.set(day, { date: day, salesFils: special[day] ?? 10_000, hours: new Map() })
  }
  return out
}

const match = (day: string, title = 'City derby', kind = 'match'): TownEvent => ({
  title,
  kind,
  from: day,
  to: day,
})

describe('what is on in town', () => {
  const history = fridays({ '2027-02-05': 15_000, '2027-03-05': 13_000 })

  it('expects what the same event did before, against ordinary days of that weekday', () => {
    const all = [match('2027-02-05'), match('2027-03-05'), match('2027-05-07', 'city derby ')]
    expect(effectOf(all[2] as TownEvent, all, history, new Set())).toEqual({
      liftBp: 4_000,
      days: 2,
      from: 'same',
    })
    expect(liftOn('2027-05-07', all, history, new Set())).toEqual({ titles: ['city derby '], liftBp: 4_000 })
  })

  it('learns from others of its kind only once there are three, and from nothing says nothing', () => {
    const two = [match('2027-02-05', 'A'), match('2027-03-05', 'B'), match('2027-05-07', 'C')]
    expect(effectOf(two[2] as TownEvent, two, history, new Set())).toBeNull()
    const three = [...two, match('2027-03-12', 'D')]
    expect(effectOf(three[2] as TownEvent, three, history, new Set())).toMatchObject({
      from: 'kind',
      days: 3,
    })
    expect(effectOf(match('2027-05-07', 'Unseen', 'concert'), two, history, new Set())).toBeNull()
  })

  it('reads the dates sheets have and refuses what is not one', () => {
    expect(sheetDate('2027-03-12')).toBe('2027-03-12')
    expect(sheetDate(' 2/3/2027 ')).toBe('2027-03-02')
    expect(sheetDate('31/02/2027')).toBeNull()
    expect(sheetDate('next Friday')).toBeNull()
  })
})
