import { describe, expect, it } from 'vitest'
import { mayBeSealedDrink } from '../src/index.ts'

describe('house drinks and excise', () => {
  it('points at drinks that may be sold sealed, and no others', () => {
    for (const name of ['Bottled iced tea', 'Cold brew', 'House kombucha']) {
      expect(mayBeSealedDrink({ type: 'drink', name })).toBe(true)
    }
    expect(mayBeSealedDrink({ type: 'drink', name: 'Tea', nameAr: 'شاي مثلج' })).toBe(true)
    for (const name of ['Mint lemonade', 'Latte', 'Bottled water']) {
      expect(mayBeSealedDrink({ type: 'drink', name })).toBe(false)
    }
    expect(mayBeSealedDrink({ type: 'food', name: 'Cold brew cake' })).toBe(false)
  })
})
