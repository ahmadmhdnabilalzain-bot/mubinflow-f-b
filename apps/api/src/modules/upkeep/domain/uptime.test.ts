import { describe, expect, it } from 'vitest'
import { daysOf, uptimeOf } from './uptime.ts'

const first = new Date('2027-01-01T00:00:00Z')
const after = (minutes: number) => new Date(first.getTime() + minutes * 60_000 + 5_000)

describe('uptime', () => {
  it('says nothing before there is an hour to go by', () => {
    expect(uptimeOf(null, after(0), 0).percent).toBeNull()
    expect(uptimeOf(first, after(59), 59).percent).toBeNull()
  })

  it('is the share of minutes in which the server was running, never rounded up', () => {
    expect(uptimeOf(first, after(1_000), 1_000)).toMatchObject({ percent: 100, downMinutes: 0 })
    expect(uptimeOf(first, after(1_000), 990)).toMatchObject({ percent: 99, downMinutes: 10 })
    expect(uptimeOf(first, after(43_200), 43_199).percent).toBe(99.99)
  })
})

describe('the days of the status page', () => {
  /** Dubai is UTC + 4: its 2 January begins at 20:00 UTC on the 1st. */
  const at = (iso: string) => new Date(iso)
  const minutes = (from: string, count: number) =>
    Array.from({ length: count }, (_, i) => new Date(Date.parse(from) + i * 60_000))

  it('gives each day of the UAE its share of watched minutes, and no figure before watching began', () => {
    const days = daysOf(
      at('2027-01-01T19:00:00Z'),
      at('2027-01-01T22:00:00Z'),
      [
        ...minutes('2027-01-01T19:00:00Z', 60),
        // Of the two hours after midnight in Dubai, one and a half.
        ...minutes('2027-01-01T20:00:00Z', 90),
      ],
      [],
      3,
    )
    expect(days).toEqual([
      { date: '2026-12-31', percent: null },
      { date: '2027-01-01', percent: 100 },
      { date: '2027-01-02', percent: 75 },
    ])
  })

  it('leaves announced work out of both sides', () => {
    const days = daysOf(
      at('2027-01-01T20:00:00Z'),
      at('2027-01-01T22:00:00Z'),
      minutes('2027-01-01T21:00:00Z', 60),
      [{ from: at('2027-01-01T20:00:00Z'), to: at('2027-01-01T21:00:00Z') }],
      1,
    )
    expect(days).toEqual([{ date: '2027-01-02', percent: 100 }])
  })
})
