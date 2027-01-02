import { describe, expect, it } from 'vitest'
import { amountAt, priceChanges } from './prices-told.ts'

const coffee = { unit: 2_000, extras: 300 }
const line = { key: 'a', told: coffee }

describe('a basket begun before a price changed', () => {
  it('is told of it, with what it was and what it is', () => {
    expect(priceChanges([line], () => ({ unit: 2_500, extras: 300 }))).toEqual([
      { key: 'a', was: coffee, now: { unit: 2_500, extras: 300 } },
    ])
    expect(priceChanges([line], () => ({ unit: 2_000, extras: 400 }))).toHaveLength(1)
  })

  it('has nothing to say when the price is the same, or the item is not known', () => {
    expect(priceChanges([line], () => ({ ...coffee }))).toEqual([])
    expect(priceChanges([line], () => null)).toEqual([])
    expect(priceChanges([{ key: 'b' }], () => coffee)).toEqual([])
  })

  it('is not told of a changed price when it is the line that changed', () => {
    const plain = { key: 'a', told: { ...coffee, of: 'full fat' } }
    expect(priceChanges([plain], () => ({ unit: 2_000, extras: 400, of: 'oat' }))).toEqual([])
    expect(priceChanges([plain], () => ({ unit: 2_500, extras: 300, of: 'full fat' }))).toHaveLength(1)
  })

  it('adds up at the old price until then, by the portion and by weight', () => {
    expect(amountAt(coffee, 2_000, false)).toBe(4_600)
    expect(amountAt({ unit: 32_000, extras: 0 }, 250_000, true)).toBe(8_000)
  })
})
