import { describe, expect, it } from 'vitest'
import { ageOf, oldestFirst, overdueOf } from './receivables.ts'

const item = (dueDate: string, openFils: number) => ({ dueDate, openFils })

describe('age of debts', () => {
  it('counts from the due date, with the borders on the earlier side', () => {
    const age = ageOf(
      [
        item('2027-04-01', 1),
        item('2027-03-31', 2),
        item('2027-03-02', 4),
        item('2027-03-01', 8),
        item('2027-01-31', 16),
        item('2027-01-01', 32),
        item('2026-12-31', 64),
        item('2026-01-01', -1_000),
      ],
      '2027-04-01',
    )
    expect(age).toEqual({ notDueFils: 1, days30Fils: 6, days60Fils: 24, days90Fils: 32, olderFils: 64 })
    expect(overdueOf(age)).toBe(126)
  })

  it('pays the oldest first and stops when the money is used', () => {
    const shares = oldestFirst(
      [item('2027-02-01', 500), item('2027-01-01', 300), item('2027-03-01', 900)],
      600,
    )
    expect(shares.map((s) => [s.item.dueDate, s.fils])).toEqual([
      ['2027-01-01', 300],
      ['2027-02-01', 300],
    ])
  })
})
