import { describe, expect, it } from 'vitest'
import { doorAge } from './nightlife.ts'

describe('door age', () => {
  it('is 21 in every emirate by default, also in RAK while the circular is unseen', () => {
    for (const emirate of ['AUH', 'DXB', 'AJM', 'UAQ', 'FUJ', 'RAK'] as const) {
      expect(doorAge(emirate, '2027-01-01')).toBe(21)
    }
  })

  it('is 18 in RAK only once the owner confirms it, and not before 2026', () => {
    expect(doorAge('RAK', '2027-01-01', true)).toBe(18)
    expect(doorAge('RAK', '2025-12-31', true)).toBe(21)
    expect(doorAge('DXB', '2027-01-01', true)).toBe(21)
  })
})
