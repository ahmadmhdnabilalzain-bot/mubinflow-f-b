import { describe, expect, it } from 'vitest'
import { type Book, type IngredientFacts, type Recipe, usableQuantities } from './recipes.ts'
import { substituted } from './substitutes.ts'

const line = (ingredientId: string, qty: number, mode: 'add' | 'remove' = 'add') => ({
  ingredientId,
  qty,
  mode,
  channels: [],
})
const recipe = (...lines: Recipe['lines']): Recipe => ({ lines, outputQty: 1_000, scaleBp: 10_000 })
const facts = (id: string): IngredientFacts => ({
  id,
  kind: 'bought',
  stocked: false,
  usableBp: 10_000,
  packaging: false,
  baseUnit: 'g',
})
const recipes: Record<string, Recipe> = {
  'item:toast': recipe(line('butter', 10_000), line('bread', 80_000)),
  'item:cake': recipe(line('butter', 50_000)),
  'option:dry': recipe(line('butter', 0, 'remove')),
}
const book: Book = { ingredient: facts, recipe: (kind, id) => recipes[`${kind}:${id}`] }
const sold = (b: Book, menuItemId: string, options: string[] = []) =>
  Object.fromEntries(
    usableQuantities(b, {
      menuItemId,
      qty: 1_000,
      options: options.map((optionId) => ({ optionId, qty: 1 })),
    }) ?? [],
  )

describe('a stand-in ingredient', () => {
  const margarine = { from: 'butter', to: 'margarine', ratioBp: 12_000, targets: [] }

  it('takes its place at the agreed ratio, and is left out where the usual one was', () => {
    const now = substituted(book, [margarine])
    expect(sold(now, 'toast')).toEqual({ margarine: 12_000, bread: 80_000 })
    expect(sold(now, 'toast', ['dry'])).toEqual({ bread: 80_000 })
    expect(sold(book, 'toast')).toEqual({ butter: 10_000, bread: 80_000 })
  })

  it('keeps to the recipes it was agreed for', () => {
    const now = substituted(book, [{ ...margarine, targets: ['cake'] }])
    expect(sold(now, 'toast')).toEqual({ butter: 10_000, bread: 80_000 })
    expect(sold(now, 'cake')).toEqual({ margarine: 60_000 })
  })
})
