import { describe, expect, it } from 'vitest'
import { share } from './dish-profit.ts'

describe('sharing an order cost between its dishes', () => {
  it('goes by what each dish sold for, and loses no fils', () => {
    expect(share(100, [2, 1])).toEqual([67, 33])
    expect(share(100, [1, 1, 1])).toEqual([33, 34, 33])
    expect(share(-5, [1, 1]).reduce((s, x) => s + x, 0)).toBe(-5)
  })

  it('is shared evenly where nothing says otherwise', () => {
    expect(share(90, [0, 0])).toEqual([45, 45])
  })
})
