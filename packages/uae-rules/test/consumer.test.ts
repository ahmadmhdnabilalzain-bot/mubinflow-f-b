import { describe, expect, it } from 'vitest'
import { feeRefundDue } from '../src/index.ts'

describe('paying back a fee that was not shown', () => {
  it('counts seven working days, over weekends and holidays', () => {
    // Asked on a Friday: Monday 4 to Friday 8, then Monday 11 and Tuesday 12.
    expect(feeRefundDue('2027-01-01')).toBe('2027-01-12')
    // National Day 2026 falls on Wednesday and Thursday.
    expect(feeRefundDue('2026-11-30')).toBe('2026-12-11')
  })
})
