import { describe, expect, it } from 'vitest'
import { boughtTogether } from './together.ts'

/** Orders as the sets of dishes on them. */
const orders = (times: number, ...dishes: string[]) => Array.from({ length: times }, () => dishes)

describe('what is bought together', () => {
  it('names what goes with a dish far more than with any other, the most often first', () => {
    const found = boughtTogether([
      ...orders(8, 'coffee', 'cake'),
      ...orders(6, 'coffee', 'cookie'),
      ...orders(20, 'water', 'burger'),
      ...orders(10, 'coffee'),
    ])
    expect(found.coffee).toEqual(['cake', 'cookie'])
    expect(found.cake).toEqual(['coffee'])
    expect(found.burger).toEqual(['water'])
  })

  it('says nothing on too little to go by', () => {
    expect(boughtTogether([...orders(4, 'coffee', 'cake'), ...orders(30, 'coffee')])).toEqual({})
  })

  it('leaves out what is on nearly every order, which goes with no dish in particular', () => {
    const found = boughtTogether([
      ...orders(10, 'water', 'burger'),
      ...orders(10, 'water', 'salad'),
      ...orders(10, 'water', 'soup'),
      ...orders(10, 'water', 'pasta'),
      ...orders(1, 'bread'),
    ])
    expect(found.burger).toBeUndefined()
  })
})
