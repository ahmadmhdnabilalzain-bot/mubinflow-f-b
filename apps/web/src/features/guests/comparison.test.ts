import { describe, expect, it } from 'vitest'
import { broughtBack } from './comparison.ts'

const groups = {
  written: 40,
  writtenCame: 10,
  writtenSpendFils: 80_000,
  held: 10,
  heldCame: 1,
  heldSpendFils: 5_000,
  complete: true,
}

describe('what a message brought back', () => {
  it('counts only what was spent above those who got nothing', () => {
    expect(broughtBack(groups)).toEqual({
      eachFils: 2_000,
      heldEachFils: 500,
      extraFils: 60_000,
      small: true,
    })
  })

  it('claims nothing when those held back spent as much or more', () => {
    expect(broughtBack({ ...groups, heldSpendFils: 40_000 }).extraFils).toBe(0)
    expect(broughtBack({ ...groups, held: 40, heldSpendFils: 1 }).small).toBe(false)
  })
})
