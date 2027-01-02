import { describe, expect, it } from 'vitest'
import { vatRecordsKeptUntil } from '../src/index.ts'

describe('how long a VAT period’s records are kept', () => {
  it('is five years from its end, and two more while a refund claim for it is undecided', () => {
    expect(vatRecordsKeptUntil('2026-12-31', false)).toBe('2031-12-31')
    expect(vatRecordsKeptUntil('2026-12-31', true)).toBe('2033-12-31')
    expect(vatRecordsKeptUntil('2028-02-29', false)).toBe('2033-02-28')
  })
})
