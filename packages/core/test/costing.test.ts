import { describe, expect, it } from 'vitest'
import {
  costFromBills,
  costRecipe,
  grossQty,
  type IngredientSource,
  itemProfit,
  microToFils,
  movingAverage,
  toMilli,
  unitCostFrom,
} from '../src/index.ts'

const bills = [
  { date: '2026-12-01', netFils: 40_000, qty: toMilli(10, 'kg') }, // AED 40/kg
  { date: '2026-12-10', netFils: 22_000, qty: toMilli(5, 'kg') }, // AED 44/kg
  { date: '2026-12-20', netFils: 100_000, qty: toMilli(20, 'kg') }, // AED 50/kg
  { date: '2026-11-01', netFils: 99_999, qty: toMilli(1, 'kg') }, // older than the last three
]
const perKg = (aed: number) => aed * 1000

describe('ingredient cost from supplier bills', () => {
  it('last bill', () => {
    expect(costFromBills(bills, { kind: 'last_bill' })).toBe(perKg(50))
  })
  it('average of the last 3, by what was paid in total', () => {
    // (400 + 220 + 1000) / 35 kg = AED 46.285714/kg
    expect(costFromBills(bills, { kind: 'average_of_last', bills: 3, weighting: 'weighted' })).toBe(46286)
  })
  it('average of the last 3, plain average of the prices', () => {
    expect(costFromBills(bills, { kind: 'average_of_last', bills: 3, weighting: 'simple' })).toBe(44667)
  })
  it('uses what exists when there are fewer bills, and nothing when there are none', () => {
    const method = { kind: 'average_of_last', bills: 3, weighting: 'weighted' } as const
    expect(costFromBills(bills.slice(0, 1), method)).toBe(perKg(40))
    expect(costFromBills([], method)).toBeNull()
  })
  it('moving average, including after stock went negative', () => {
    const received = { qty: toMilli(10, 'kg'), unitCost: perKg(50) }
    expect(movingAverage({ qty: toMilli(10, 'kg'), unitCost: perKg(40) }, received)).toBe(perKg(45))
    expect(movingAverage({ qty: toMilli(-2, 'kg'), unitCost: perKg(40) }, received)).toBe(perKg(50))
  })
  it('keeps precision for cheap ingredients', () => {
    expect(unitCostFrom(100, toMilli(1, 'kg'))).toBe(1000) // salt at AED 1/kg
  })
})

describe('recipes', () => {
  const store: Record<string, IngredientSource> = {
    chicken: { kind: 'bought', unitCost: perKg(20) },
    yoghurt: { kind: 'bought', unitCost: perKg(8) },
    saffron: { kind: 'bought', unitCost: null },
    marinade: {
      kind: 'prepared',
      recipe: {
        outputQty: toMilli(1, 'kg'),
        components: [{ ingredientId: 'yoghurt', qty: toMilli(1, 'kg'), yieldBp: 10_000 }],
      },
    },
  }
  it('adds trimming loss and goes through prep items', () => {
    expect(grossQty(toMilli(200, 'g'), 8000)).toBe(toMilli(250, 'g'))
    const cost = costRecipe(
      {
        outputQty: 1000,
        components: [
          { ingredientId: 'chicken', qty: toMilli(200, 'g'), yieldBp: 8000 }, // 250 g = AED 5.00
          { ingredientId: 'marinade', qty: toMilli(50, 'g'), yieldBp: 10_000 }, // AED 0.40
        ],
      },
      (id) => store[id],
    )
    expect(microToFils(cost.totalMicro)).toBe(540)
    expect(cost.missing).toEqual([])
  })
  it('reports ingredients that have no price yet', () => {
    const cost = costRecipe(
      { outputQty: 1000, components: [{ ingredientId: 'saffron', qty: 100, yieldBp: 10_000 }] },
      (id) => store[id],
    )
    expect(cost.missing).toEqual(['saffron'])
  })
  it('refuses a prep item that contains itself', () => {
    const loop: IngredientSource = {
      kind: 'prepared',
      recipe: { outputQty: 1000, components: [{ ingredientId: 'loop', qty: 1, yieldBp: 10_000 }] },
    }
    expect(() =>
      costRecipe(
        { outputQty: 1000, components: [{ ingredientId: 'loop', qty: 1, yieldBp: 10_000 }] },
        () => loop,
      ),
    ).toThrow(/loop/)
  })
  it('net profit per item', () => {
    expect(
      itemProfit({
        netPriceFils: 4000,
        ingredientCostFils: 1000,
        commissionFils: 1200,
        packagingCostFils: 200,
      }),
    ).toEqual({ profitFils: 1600, marginBp: 4000 })
  })
})
