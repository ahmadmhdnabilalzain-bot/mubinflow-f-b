import { describe, expect, it } from 'vitest'
import { joinLine, type KnownIngredient, textKey } from './reading.ts'

const ingredients: KnownIngredient[] = [
  { id: 'chicken', name: 'Chicken', nameAr: 'دجاج', baseUnit: 'g', packs: [] },
  { id: 'breast', name: 'Chicken breast', nameAr: null, baseUnit: 'g', packs: [] },
  {
    id: 'tomato',
    name: 'Tomatoes',
    nameAr: 'طماطم',
    baseUnit: 'g',
    packs: [{ name: 'Crate', qty: 8_000_000 }],
  },
  { id: 'milk', name: 'Milk', nameAr: 'حليب', baseUnit: 'ml', packs: [] },
]
const join = (text: string, quantity: number | null, unit: string | null, learned = new Map()) =>
  joinLine({ text, quantity, unit }, ingredients, learned)

describe('joining a line of a bill', () => {
  it('finds the ingredient by its whole name, the longest first, in English or Arabic', () => {
    expect(join('CHICKEN BREAST 2.5KG A-GRADE', 10, 'kg')).toMatchObject({
      ingredientId: 'breast',
      qty: 10_000_000,
    })
    expect(join('Whole chicken', 3, 'kg')).toMatchObject({ ingredientId: 'chicken', qty: 3_000_000 })
    expect(join('طماطم طازجة', 2, 'كجم')).toMatchObject({ ingredientId: 'tomato', qty: 2_000_000 })
    expect(join('Tomato', 2, 'Crate')).toMatchObject({ ingredientId: 'tomato', qty: 16_000_000 })
  })

  it('leaves the quantity open when the unit says nothing about this ingredient', () => {
    expect(join('Fresh milk', 4, 'carton')).toMatchObject({ ingredientId: 'milk', qty: null })
    expect(join('Fresh milk', 4, 'kg')).toMatchObject({ ingredientId: 'milk', qty: null })
    expect(join('Delivery charge', null, null)).toEqual({
      account: 'other',
      ingredientId: null,
      qty: null,
      how: 'none',
    })
  })

  it('prefers what a person chose before for this wording', () => {
    const learned = new Map([
      [textKey('Fresh milk 12x1L'), { account: 'stock', ingredientId: 'milk', perUnitQty: 12_000_000 }],
      [textKey('Delivery charge'), { account: 'delivery', ingredientId: null, perUnitQty: null }],
    ])
    expect(join('FRESH MILK 12 x 1 L', 2, 'ctn', learned)).toEqual({
      account: 'stock',
      ingredientId: 'milk',
      qty: 24_000_000,
      how: 'learned',
    })
    expect(join('Delivery charge', null, null, learned)).toMatchObject({
      account: 'delivery',
      how: 'learned',
    })
  })
})
