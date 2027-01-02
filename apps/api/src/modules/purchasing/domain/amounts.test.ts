import { describe, expect, it } from 'vitest'
import {
  aboveOrder,
  billKey,
  billStatus,
  billTotals,
  compare,
  packsFor,
  priceOfPacks,
  qtyOf,
} from './amounts.ts'

describe('buying amounts', () => {
  it('turns packs into quantity and money without losing fils', () => {
    // 2.5 cartons of 12 L at AED 48.99.
    expect(qtyOf(12_000_000, 2_500)).toBe(30_000_000)
    expect(priceOfPacks(4_899, 2_500)).toBe(12_248)
    expect(packsFor(25_000_000, 12_000_000)).toBe(3_000)
    for (let packs = 1_000; packs <= 50_000; packs += 1_000)
      expect(priceOfPacks(333, packs)).toBe((333 * packs) / 1_000)
  })

  it('sees the same bill number however it is typed', () => {
    expect(billKey(' inv-00/12 ')).toBe(billKey('INV0012'))
    expect(billKey('A1')).not.toBe(billKey('A2'))
  })

  it('shows what differs from the delivery', () => {
    expect(compare({ qty: 10_000, netFils: 1_100 }, { qty: 9_000, valueFils: 900 })).toEqual({
      qtyDifference: 1_000,
      priceDifferenceFils: 100,
    })
  })

  it('claims VAT only from registered suppliers and claimable lines', () => {
    const lines = [
      { netFils: 10_000, vatFils: 500, claimVat: true },
      { netFils: 2_000, vatFils: 100, claimVat: false },
    ]
    expect(billTotals(lines, true)).toEqual({
      netFils: 12_000,
      vatFils: 600,
      totalFils: 12_600,
      recoverableVatFils: 500,
    })
    expect(billTotals(lines, false).recoverableVatFils).toBe(0)
    expect(billStatus(100, 0, 0)).toBe('open')
    expect(billStatus(100, 40, 0)).toBe('part_paid')
    expect(billStatus(100, 40, 60)).toBe('paid')
  })
})

it('tells a bill above the ordered price by more than a percentage, to the fil', () => {
  const ordered = { priceFils: 18_000, packQty: 10_000_000 }
  const asks = (netFils: number, percent: number) =>
    aboveOrder({ qty: 10_000_000, netFils }, ordered, percent)
  expect(asks(18_000, 0)).toBe(false)
  expect(asks(18_001, 0)).toBe(true)
  expect(asks(18_900, 5)).toBe(false)
  expect(asks(18_901, 5)).toBe(true)
  expect(aboveOrder({ qty: 5_000_000, netFils: 9_000 }, ordered, 0)).toBe(false)
})
