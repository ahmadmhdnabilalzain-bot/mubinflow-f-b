import { describe, expect, it } from 'vitest'
import { type BillPrice, priceShocks } from './shock.ts'

/** `perKg` is in fils; one kilogram is 1 000 000 milli grams. */
const bill = (date: string, perKg: number, extra: Partial<BillPrice> = {}): BillPrice => ({
  ingredientId: 'chicken',
  billId: `${date}:${perKg}`,
  date,
  qty: 10_000_000,
  netFils: perKg * 10,
  supplierName: 'Farm',
  ...extra,
})
const shocks = (prices: BillPrice[]) => priceShocks(prices, '2027-01-01', 500)

describe('price shock', () => {
  it('names an ingredient whose newest bill is above the usual', () => {
    const [found] = shocks([bill('2026-12-01', 2_000), bill('2027-01-05', 2_160)])
    expect(found).toMatchObject({ ingredientId: 'chicken', riseBp: 800, date: '2027-01-05' })
  })

  it('says nothing at the limit, for a fall, or when the dear bill is old', () => {
    expect(shocks([bill('2026-12-01', 2_000), bill('2027-01-05', 2_100)])).toEqual([])
    expect(shocks([bill('2026-12-01', 2_000), bill('2027-01-05', 1_500)])).toEqual([])
    expect(shocks([bill('2026-11-01', 2_000), bill('2026-12-05', 3_000)])).toEqual([])
  })

  it('keeps the rise in view when the next bills repeat the new price', () => {
    const [found] = shocks([
      bill('2026-12-01', 2_000),
      bill('2027-01-05', 2_200),
      bill('2027-01-08', 2_200, { billId: 'b2' }),
      bill('2027-01-12', 2_200, { billId: 'b3' }),
      bill('2027-01-15', 2_200, { billId: 'b4' }),
    ])
    expect(found?.riseBp).toBe(1_000)
  })

  it('weighs the usual by quantity and counts two lines of one bill as one price', () => {
    const [found] = shocks([
      bill('2026-11-01', 1_000, { qty: 1_000_000, netFils: 1_000 }),
      bill('2026-12-01', 2_000),
      bill('2027-01-05', 3_000, { billId: 'x', qty: 1_000_000, netFils: 3_000 }),
      bill('2027-01-05', 2_000, { billId: 'x', qty: 1_000_000, netFils: 2_000 }),
    ])
    // Usual: 21 000 fils for 11 kg. Now: 5 000 fils for 2 kg.
    expect(found?.riseBp).toBe(Math.round(((2_500 - 21_000 / 11) * 10_000) / (21_000 / 11)))
  })

  it('compares a new ingredient with its own earlier bills, and needs one', () => {
    expect(shocks([bill('2027-01-05', 2_000)])).toEqual([])
    expect(shocks([bill('2027-01-02', 2_000), bill('2027-01-05', 2_400)])).toHaveLength(1)
  })
})
