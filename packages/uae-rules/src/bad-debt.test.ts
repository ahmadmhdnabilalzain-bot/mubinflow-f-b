import { describe, expect, it } from 'vitest'
import { reliefFrom } from './bad-debt.ts'

describe('VAT relief on an unpaid bill', () => {
  it('may be claimed once more than six months have passed', () => {
    expect(reliefFrom('2027-01-01')).toBe('2027-07-02')
    expect(reliefFrom('2027-08-31')).toBe('2028-03-01')
    expect(reliefFrom('2026-12-15')).toBe('2027-06-16')
  })
})
