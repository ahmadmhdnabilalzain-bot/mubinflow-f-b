import { describe, expect, it } from 'vitest'
import { endedVatPeriod } from '../src/vat-period.ts'

describe('the VAT period that has ended', () => {
  it('is last month for a company that files every month', () => {
    expect(endedVatPeriod('2027-04-01', 1, 1)).toEqual({ from: '2027-03-01', to: '2027-03-31' })
    expect(endedVatPeriod('2027-01-15', 1, 1)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('follows the quarter of the certificate', () => {
    expect(endedVatPeriod('2027-04-01', 3, 1)).toEqual({ from: '2027-01-01', to: '2027-03-31' })
    // Quarters from February: on 1 April the last one that ended is November to January.
    expect(endedVatPeriod('2027-04-01', 3, 2)).toEqual({ from: '2026-11-01', to: '2027-01-31' })
    expect(endedVatPeriod('2027-01-02', 3, 3)).toEqual({ from: '2026-09-01', to: '2026-11-30' })
  })
})
