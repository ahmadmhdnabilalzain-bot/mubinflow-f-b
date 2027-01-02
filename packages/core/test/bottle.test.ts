import { describe, expect, it } from 'vitest'
import { openBottleQty } from '../src/bottle.ts'

describe('an open bottle on the scale', () => {
  const bottle = { bottleQty: 700_000, fullG: 1_200, tareG: 500 }

  it('holds what it weighs above the empty bottle, as a share of a full one', () => {
    expect(openBottleQty(850, bottle)).toBe(350_000)
    expect(openBottleQty(1_200, bottle)).toBe(700_000)
  })

  it('is never less than empty or more than full', () => {
    expect(openBottleQty(480, bottle)).toBe(0)
    expect(openBottleQty(1_300, bottle)).toBe(700_000)
  })
})
