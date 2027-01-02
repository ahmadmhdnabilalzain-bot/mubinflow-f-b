import { afterEach, describe, expect, it, vi } from 'vitest'
import { setClosingHour, tradingDay } from './trading-day.ts'

describe('the day a date field starts on', () => {
  afterEach(() => vi.useRealTimers())

  it('is still yesterday until the branch closes its day', () => {
    // Half past three in the morning in Dubai, on the third.
    vi.useFakeTimers({ now: new Date('2027-01-03T03:30:00+04:00') })
    setClosingHour(5)
    expect(tradingDay()).toBe('2027-01-02')
    setClosingHour(3)
    expect(tradingDay()).toBe('2027-01-03')
  })
})
