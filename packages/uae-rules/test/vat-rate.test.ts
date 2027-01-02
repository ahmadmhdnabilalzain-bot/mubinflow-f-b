import { describe, expect, it } from 'vitest'
import { VAT_RATE, VAT_RATE_BP, VAT_RATES, vatRateOn } from '../src/index.ts'

describe('the standard VAT rate over time', () => {
  it('is nothing before 2018 and 5% from then on', () => {
    expect(vatRateOn('2017-12-31')).toBe(0)
    expect(vatRateOn('2018-01-01')).toBe(500)
    expect(vatRateOn('2031-06-30')).toBe(500)
  })

  it('takes a supply at the rate of its own day once the rate changes', () => {
    const changed = [
      { ...VAT_RATE, validTo: '2029-12-31' },
      { ...VAT_RATE, rateBp: 700, validFrom: '2030-01-01' },
    ]
    expect(vatRateOn('2029-12-31', changed)).toBe(500)
    expect(vatRateOn('2030-01-01', changed)).toBe(700)
  })

  it('keeps the rows in order, without gaps or overlaps', () => {
    for (const [i, row] of VAT_RATES.entries()) {
      const next = VAT_RATES[i + 1]
      if (!next) {
        expect(row.validTo).toBeUndefined()
        continue
      }
      const after = new Date(`${row.validTo}T00:00:00Z`)
      after.setUTCDate(after.getUTCDate() + 1)
      expect(next.validFrom).toBe(after.toISOString().slice(0, 10))
    }
    expect(VAT_RATE_BP).toBe(VAT_RATES.at(-1)?.rateBp)
  })
})
