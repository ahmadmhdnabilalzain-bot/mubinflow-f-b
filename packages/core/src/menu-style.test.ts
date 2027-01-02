import { describe, expect, it } from 'vitest'
import { legendOf, menuPrice, shownSigns, signsOf } from './menu-style.ts'

const dish = {
  diets: ['vegetarian', 'spicy'],
  allergens: ['peanuts'],
  containsAlcohol: true,
  containsPork: false,
}

describe('a price on a menu', () => {
  it('is written as the venue writes it, and never loses fils', () => {
    expect([menuPrice(4_800, 'decimals'), menuPrice(4_800, 'aed'), menuPrice(4_800, 'number')]).toEqual([
      'AED 48.00',
      'AED 48',
      '48',
    ])
    expect(menuPrice(4_850, 'number')).toBe('48.50')
    expect(menuPrice(4_800, 'aed', 'ar')).toBe('48 د.إ')
  })
})

describe('signs beside a dish', () => {
  it('always include what the law wants, with the venue’s letter where it chose one', () => {
    expect(shownSigns([]).map((s) => s.sign)).toEqual(['alcohol', 'pork'])
    expect(signsOf(dish, [])).toEqual([{ sign: 'alcohol', letter: 'A' }])
    expect(
      signsOf(dish, [
        { sign: 'nuts', letter: 'N' },
        { sign: 'alcohol', letter: 'AL' },
        { sign: 'vegan', letter: 'VG' },
      ]).map((s) => s.letter),
    ).toEqual(['N', 'AL'])
  })

  it('give a legend of what the menu really carries', () => {
    const chosen = [{ sign: 'vegetarian' as const, letter: 'V' }]
    expect(legendOf([dish], chosen).map((s) => s.sign)).toEqual(['vegetarian', 'alcohol'])
    expect(legendOf([], chosen)).toEqual([])
  })
})
