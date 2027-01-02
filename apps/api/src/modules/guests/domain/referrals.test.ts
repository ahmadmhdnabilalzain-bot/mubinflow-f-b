import { describe, expect, it } from 'vitest'
import { qualifies } from './referrals.ts'

const rule = { from: '2027-01-01', to: '2027-04-01', minFils: 5_000 }

describe('the bill that earns a friend’s reward', () => {
  it('is paid within the time, and big enough after what was given back', () => {
    expect(qualifies({ businessDay: '2027-01-01', leftFils: 5_000 }, rule)).toBe(true)
    expect(qualifies({ businessDay: '2026-12-31', leftFils: 9_000 }, rule)).toBe(false)
    expect(qualifies({ businessDay: '2027-04-02', leftFils: 9_000 }, rule)).toBe(false)
    expect(qualifies({ businessDay: '2027-02-01', leftFils: 4_999 }, rule)).toBe(false)
  })

  it('is never a bill that was given back whole, even with no smallest bill', () => {
    expect(qualifies({ businessDay: '2027-02-01', leftFils: 0 }, { ...rule, minFils: 0 })).toBe(false)
  })
})
