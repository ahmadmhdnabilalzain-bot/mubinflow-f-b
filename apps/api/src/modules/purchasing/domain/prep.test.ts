import { describe, expect, it } from 'vitest'
import { type PrepIngredient, planPrep, roundUp } from './prep.ts'

const item = (
  more: Partial<PrepIngredient & { baseUnit: 'g' | 'ml' | 'pc' }>,
): PrepIngredient & { baseUnit: 'g' | 'ml' | 'pc' } => ({
  ingredientId: 'x',
  kind: 'bought',
  stocked: false,
  storage: 'frozen',
  baseUnit: 'g',
  needQty: 4_370_000,
  haveQty: 20_000_000,
  ...more,
})

describe('the plan to thaw and prepare', () => {
  it('rounds up to what a person can weigh', () => {
    expect(roundUp(437_000, 'g')).toBe(500_000)
    expect(roundUp(1_001, 'pc')).toBe(2_000)
  })

  it('takes out of the freezer what the day needs, and no more than there is', () => {
    expect(planPrep([item({})])).toMatchObject([{ task: 'thaw', qty: 4_400_000, short: false }])
    expect(planPrep([item({ haveQty: 1_000_000 })])).toMatchObject([
      { task: 'thaw', qty: 1_000_000, short: true },
    ])
    expect(planPrep([item({ haveQty: -5 })])).toMatchObject([{ qty: 0, short: true }])
    expect(planPrep([item({ needQty: 0 })])).toEqual([])
    expect(planPrep([item({ storage: 'chilled' })])).toEqual([])
  })

  it('makes only what is missing of a prepared item that is kept in stock', () => {
    const sauce = {
      kind: 'prepared' as const,
      stocked: true,
      storage: 'chilled' as const,
      baseUnit: 'ml' as const,
    }
    expect(planPrep([item({ ...sauce, needQty: 3_000_000, haveQty: 1_250_000 })])).toMatchObject([
      { task: 'make', qty: 1_800_000 },
    ])
    expect(planPrep([item({ ...sauce, needQty: 1_000_000, haveQty: 2_000_000 })])).toEqual([])
    expect(planPrep([item({ ...sauce, stocked: false })])).toEqual([])
  })
})
