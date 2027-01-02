import { describe, expect, it } from 'vitest'
import { expectedLoad } from './load.ts'

const HISTORY = ['2027-01-01', '2026-12-25']

describe('guests expected hour by hour', () => {
  it('averages the weeks that had sales and counts the hour before the bill', () => {
    const load = expectedLoad(
      [
        { day: '2027-01-01', hour: 21, covers: 4 },
        { day: '2027-01-01', hour: 21, covers: null },
        { day: '2026-12-31', hour: 21, covers: 100 },
      ],
      HISTORY,
      [],
      4,
    )
    expect([load.get(19), load.get(20), load.get(21), load.get(22)]).toEqual([undefined, 6, 6, undefined])
  })

  it('counts a bill after midnight to the night before', () => {
    const load = expectedLoad([{ day: '2027-01-01', hour: 1, covers: 8 }], HISTORY, [], 4)
    expect([load.get(24), load.get(25)]).toEqual([8, 8])
  })

  it('lets bookings raise what history says, never lower it', () => {
    const sales = [{ day: '2027-01-01', hour: 21, covers: 10 }]
    const load = expectedLoad(
      sales,
      HISTORY,
      [
        { minutes: 20 * 60 + 30, party: 30 },
        { minutes: 12 * 60, party: 2 },
      ],
      4,
    )
    expect([load.get(12), load.get(13), load.get(20), load.get(21)]).toEqual([2, 2, 30, 30])
  })
})
