import { describe, expect, it } from 'vitest'
import { monthsFrom, shareIn, splitProfit } from './partners.ts'

describe('sharing a profit', () => {
  it('adds up to the fils, whatever the shares', () => {
    expect(splitProfit(100, [3333, 3333, 3334])).toEqual([33, 33, 34])
    expect(splitProfit(1, [5000, 5000])).toEqual([1, 0])
    expect(splitProfit(100_001, [5000, 2500])).toEqual([50_001, 25_000])
    // A loss is shared the same way.
    expect(splitProfit(-100, [3333, 3333, 3334])).toEqual([-33, -33, -34])
    expect(splitProfit(0, [10_000])).toEqual([0])
    for (const profit of [7, 999_999_999_999, -12_345]) {
      expect(splitProfit(profit, [4000, 3500, 2500]).reduce((s, x) => s + x, 0)).toBe(profit)
    }
  })

  it('uses the share that held in the month, the latest correction winning', () => {
    const settings = [
      { fromMonth: '2027-01', shareBp: 5000, setAt: '2027-01-01' },
      { fromMonth: '2027-04', shareBp: 4000, setAt: '2027-03-20' },
      { fromMonth: '2027-01', shareBp: 5500, setAt: '2027-01-02' },
    ]
    expect(shareIn('2026-12', settings)).toBe(0)
    expect(shareIn('2027-03', settings)).toBe(5500)
    expect(shareIn('2027-04', settings)).toBe(4000)
  })

  it('counts months over a new year', () => {
    expect(monthsFrom('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })
})
