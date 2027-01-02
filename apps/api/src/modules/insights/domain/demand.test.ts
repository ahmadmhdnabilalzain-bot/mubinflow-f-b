import { addDays } from '@mubinflow/core'
import { describe, expect, it } from 'vitest'
import {
  type Calendar,
  comparableDays,
  type DemandDay,
  expectDay,
  kindOf,
  misses,
  partOf,
  seasonFactorBp,
} from './demand.ts'

const plain: Calendar = { isRamadan: () => false, holiday: () => undefined }
const day = (qty: number, guests = 40): DemandDay => ({
  guests,
  dishes: new Map([['pizza', [0, qty, 0, 0]]]),
})
const weeksBefore = (date: string, quantities: number[]) =>
  new Map(quantities.map((q, i) => [addDays(date, -7 * (i + 1)), day(q)]))

describe('what sells on a day', () => {
  const friday = '2027-03-19'

  it('splits the day into parts, and the small hours stay with the night before', () => {
    expect([2, 8, 12, 19, 23].map((h) => partOf(h, 5))).toEqual([
      'late',
      'morning',
      'midday',
      'evening',
      'late',
    ])
  })

  it('weighs the newest week most and keeps the day part', () => {
    const expected = expectDay(friday, weeksBefore(friday, [30_000, 20_000, 10_000]), plain)
    expect(expected.basedOn).toHaveLength(3)
    // (30*3 + 20*2 + 10*1) / 6
    expect(expected.dishes.get('pizza')).toEqual([0, 23_300, 0, 0])
  })

  it('says nothing rather than guessing from two days', () => {
    const expected = expectDay(friday, weeksBefore(friday, [30_000, 20_000]), plain)
    expect(expected.basedOn).toEqual([])
    expect(expected.dishes.size).toBe(0)
  })

  it('raises every dish when bookings already say more guests than usual', () => {
    const history = weeksBefore(friday, [20_000, 20_000, 20_000])
    expect(expectDay(friday, history, plain, 30).bookingBp).toBe(10_000)
    const busy = expectDay(friday, history, plain, 60)
    expect(busy.bookingBp).toBe(15_000)
    expect(busy.dishes.get('pizza')?.[1]).toBe(30_000)
  })

  it('compares Eid with earlier Eid days, not with ordinary Fridays', () => {
    const calendar: Calendar = {
      isRamadan: () => false,
      holiday: (d) => (d === friday || d === '2026-05-27' ? 'Eid Al Adha' : undefined),
    }
    expect(kindOf(friday, calendar)).toBe('eid')
    const history = weeksBefore(friday, [20_000, 20_000, 20_000])
    expect(comparableDays(friday, history, calendar)).toEqual([])
    history.set('2026-05-27', day(90_000))
    expect(comparableDays(friday, history, calendar)).toEqual(['2026-05-27'])
  })

  it('compares Ramadan only with Ramadan', () => {
    const calendar: Calendar = { isRamadan: (d) => d >= '2027-02-08', holiday: () => undefined }
    const history = weeksBefore(friday, [5_000, 6_000, 7_000, 8_000, 9_000, 90_000, 90_000])
    expect(comparableDays(friday, history, calendar)).toHaveLength(5)
  })

  it('tells how far off it was, without dishes cancelling each other out', () => {
    const today = '2027-03-20'
    const history = weeksBefore(friday, [20_000, 20_000, 20_000])
    history.set(friday, day(25_000))
    expect(misses(today, history, plain)).toMatchObject({ days: 1, allBp: 2_000 })
    expect(misses(today, new Map(), plain)).toMatchObject({ days: 0, allBp: null })
  })

  it('leans to the season only when last year is known', () => {
    const today = '2027-03-19'
    expect(seasonFactorBp(today, today, new Map(), plain)).toBeNull()
    const history = new Map<string, DemandDay>()
    for (let i = 0; i <= 60; i++) {
      const date = addDays('2026-02-01', i)
      history.set(date, day(date < '2026-03-06' ? 10_000 : 12_000))
    }
    expect(seasonFactorBp('2027-03-26', today, history, plain)).toBeGreaterThan(10_500)
  })
})
