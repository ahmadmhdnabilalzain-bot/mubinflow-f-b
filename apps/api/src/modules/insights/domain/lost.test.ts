import { describe, expect, it } from 'vitest'
import { lostIn, pieces, type Usual } from './lost.ts'

const at = (iso: string) => Date.parse(iso)

describe('the pieces of a stretch of time', () => {
  it('cuts at the hours, in UAE time', () => {
    // 13:30 to 15:15 in the UAE.
    expect(pieces(at('2027-01-08T09:30:00Z'), at('2027-01-08T11:15:00Z'), 4)).toEqual([
      { day: '2027-01-08', hour: 13, share: 0.5 },
      { day: '2027-01-08', hour: 14, share: 1 },
      { day: '2027-01-08', hour: 15, share: 0.25 },
    ])
  })

  it('gives the small hours to the night before', () => {
    // 01:00 in the UAE on the 9th, closing at 4.
    expect(pieces(at('2027-01-08T21:00:00Z'), at('2027-01-08T22:00:00Z'), 4)).toEqual([
      { day: '2027-01-08', hour: 1, share: 1 },
    ])
  })
})

describe('what was not sold', () => {
  const usual = (days: Record<string, number>): Usual => ({
    traded: new Set(Object.keys(days)),
    sold: new Map(Object.entries(days).map(([d, n]) => [`${d} 13`, { qty: n * 1_000, netFils: n * 2_000 }])),
  })
  const missing = [{ day: '2027-01-29', hour: 13, share: 1 }]

  it('takes the average of the same weekday in the weeks before', () => {
    const lost = lostIn(missing, usual({ '2027-01-22': 4, '2027-01-15': 6 }), new Set())
    expect(lost).toEqual({ qty: 5_000, netFils: 10_000 })
  })

  it('leaves out days the dish was off sale too', () => {
    const lost = lostIn(missing, usual({ '2027-01-22': 0, '2027-01-15': 6 }), new Set(['2027-01-22']))
    expect(lost?.qty).toBe(6_000)
  })

  it('says nothing when there is no earlier week', () => {
    expect(lostIn(missing, usual({ '2027-01-28': 4 }), new Set())).toBeNull()
  })

  it('counts part of an hour as part of it', () => {
    const half = [{ day: '2027-01-29', hour: 13, share: 0.5 }]
    expect(lostIn(half, usual({ '2027-01-22': 4 }), new Set())?.qty).toBe(2_000)
  })
})
