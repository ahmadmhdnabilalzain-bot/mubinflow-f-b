import { describe, expect, it } from 'vitest'
import { openShares, type Share, splitByAmounts, splitByLines, splitBySeat, splitEvenly } from './money.ts'

const total = (shares: readonly Share[], key: 'amountFils' | 'grossFils' | 'qty' = 'amountFils') =>
  shares.reduce((s, x) => s + x[key], 0)
const lines = [
  { id: 'a', qty: 1_000, grossFils: 4_500 },
  { id: 'b', qty: 2_000, grossFils: 4_001 },
  { id: 'c', qty: 1_000, grossFils: 1_000 },
]

describe('discounts', () => {
  it('takes line discounts first, then the order discount from what is left', () => {
    const shares = openShares(lines, [
      { lineId: 'a', kind: 'percent', value: 5_000 },
      { lineId: 'c', kind: 'free', value: 0 },
      { lineId: null, kind: 'percent', value: 1_000 },
    ])
    expect(shares.map((s) => s.amountFils)).toEqual([2_025, 3_601, 0])
    for (const s of shares) expect(s.discountFils + s.orderDiscountFils + s.amountFils).toBe(s.grossFils)
  })

  it('spreads an amount off the order to the fils, and never below nothing', () => {
    expect(total(openShares(lines, [{ lineId: null, kind: 'amount', value: 1_000 }]))).toBe(8_501)
    expect(total(openShares(lines, [{ lineId: null, kind: 'amount', value: 999_999 }]))).toBe(0)
    expect(total(openShares(lines, [{ lineId: 'c', kind: 'amount', value: 5_000 }]))).toBe(8_501)
  })

  it('keeps what a check already carries and prices only the rest', () => {
    const discounts = [{ lineId: null, kind: 'amount' as const, value: 1_000 }]
    const [first] = splitEvenly(openShares(lines, discounts), 3)
    const rest = openShares(lines, discounts, first)
    expect(total(rest) + total(first ?? [])).toBe(8_501)
    expect(total(rest, 'qty') + total(first ?? [], 'qty')).toBe(4_000)
  })
})

describe('splitting checks', () => {
  it('splits evenly with at most one fils between checks and nothing lost', () => {
    for (let ways = 2; ways <= 12; ways++) {
      const checks = splitEvenly(openShares(lines, []), ways)
      const sums = checks.map((c) => total(c))
      expect(sums.reduce((a, b) => a + b, 0)).toBe(9_501)
      expect(Math.max(...sums) - Math.min(...sums)).toBeLessThanOrEqual(1)
      expect(checks.flat().every((s) => s.amountFils >= 0 && s.qty >= 0)).toBe(true)
      expect(total(checks.flat(), 'qty')).toBe(4_000)
    }
  })

  it('gives each person exactly the amount they pay', () => {
    const checks = splitByAmounts(openShares(lines, []), [1, 5_000, 4_500])
    expect(checks.map((c) => total(c))).toEqual([1, 5_000, 4_500])
    expect(() => splitByAmounts(openShares(lines, []), [1, 2])).toThrow(/add up/)
  })

  it('shares a line between the checks that name it and leaves the unnamed behind', () => {
    const [one, two] = splitByLines(openShares(lines, []), [['a', 'b'], ['b']])
    expect(one?.map((s) => [s.lineId, s.amountFils, s.qty])).toEqual([
      ['a', 4_500, 1_000],
      ['b', 2_001, 1_000],
    ])
    expect(two?.map((s) => [s.lineId, s.amountFils, s.qty])).toEqual([['b', 2_000, 1_000]])
  })

  it('makes a check per seat and shares what has no seat', () => {
    const checks = splitBySeat(
      openShares(lines, []),
      new Map([
        ['a', 2],
        ['b', 1],
        ['c', null],
      ]),
    )
    expect(checks.map((c) => total(c))).toEqual([4_501, 5_000])
    expect(splitBySeat(openShares(lines, []), new Map())).toEqual([])
  })
})
