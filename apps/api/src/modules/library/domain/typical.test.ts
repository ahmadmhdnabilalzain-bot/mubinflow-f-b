import { DISHES, libraryDish } from '@mubinflow/dish-library'
import { describe, expect, it } from 'vitest'
import { typicalFigures } from './typical.ts'

const nothing = () => null
const latte = libraryDish('cafe-latte')
if (!latte) throw new Error('The library has no latte')

describe('typical cost and price', () => {
  it('asks more for the same dish where less of the price is ingredients', () => {
    const cafe = typicalFigures(latte, 'cafe', nothing)
    const canteen = typicalFigures(latte, 'canteen', nothing)
    expect(cafe?.costFils).toBe(canteen?.costFils)
    expect(cafe?.priceFils).toBeGreaterThan(canteen?.priceFils ?? 0)
    expect((cafe?.priceFils ?? 1) % 100).toBe(0)
  })

  it('takes the cost from the venue’s bills where it has them, and says when all of it is', () => {
    const guessed = typicalFigures(latte, 'cafe', nothing)
    const mine = typicalFigures(latte, 'cafe', () => 1)
    expect(guessed?.ownCosts).toBe(false)
    expect(mine?.ownCosts).toBe(true)
    expect(mine?.costFils).toBeLessThan(guessed?.costFils ?? 0)
  })

  it('has a figure for every dish with a recipe, none absurd', () => {
    for (const dish of DISHES.filter((d) => d.recipe.length > 0)) {
      const found = typicalFigures(dish, 'restaurant', nothing)
      expect(found?.costFils, dish.key).toBeGreaterThan(0)
      expect(found?.priceFils, dish.key).toBeLessThanOrEqual(150_000)
    }
  })
})
