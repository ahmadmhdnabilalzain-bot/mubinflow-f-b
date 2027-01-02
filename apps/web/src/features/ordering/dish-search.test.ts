import { describe, expect, it } from 'vitest'
import { searchDishes } from './dish-search.ts'

const menu = [
  { id: 'flat', name: 'Flat White', nameAr: 'فلات وايت', barcode: '12' },
  { id: 'latte', name: 'Iced Latte', nameAr: 'لاتيه مثلج', barcode: '6291000000017' },
  { id: 'lemon', name: 'Lemon Mint', nameAr: 'ليمون بالنعناع', barcode: '120' },
  { id: 'coffee', name: 'Arabic Coffee', nameAr: 'القهوة العربية', barcode: null },
]
const found = (typed: string) => searchDishes(menu, typed).map((i) => i.id)

describe('finding a dish', () => {
  it('finds a dish by the number guests order it by', () => {
    const numbered = [
      { id: 'dal', name: 'Dal fry', nameAr: null, dishNumber: 14 },
      { id: 'rice', name: 'Plain rice', nameAr: null, dishNumber: 4 },
    ]
    expect(searchDishes(numbered, '14').map((i) => i.id)).toEqual(['dal'])
    expect(searchDishes(numbered, '١٤').map((i) => i.id)).toEqual(['dal'])
  })

  it('goes by the first letters of the words, in either language', () => {
    expect(found('fl wh')).toEqual(['flat'])
    expect(found('fw')).toEqual(['flat'])
    expect(found('il')).toEqual(['latte'])
    expect(found('قهوة')).toEqual(['coffee'])
    expect(found('قع')).toEqual(['coffee'])
    expect(found('لا مث')).toEqual(['latte'])
  })

  it('goes by its number, the exact one first, also in Arabic digits', () => {
    expect(found('12')).toEqual(['flat', 'lemon'])
    expect(found('١٢٠')).toEqual(['lemon'])
    expect(found('6291000000017')).toEqual(['latte'])
  })

  it('still finds the middle of a name, and nothing for nothing', () => {
    expect(found('atte')).toEqual(['latte'])
    expect(found('  ')).toEqual([])
    expect(found('tea')).toEqual([])
  })
})
