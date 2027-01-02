import { describe, expect, it } from 'vitest'
import { readOrder, type WordsDish } from '../src/order-words.ts'

const option = (id: string, name: string, nameAr: string) => ({ id, name, nameAr })
const menu: WordsDish[] = [
  {
    id: 'latte',
    name: 'Latte',
    nameAr: 'لاتيه',
    options: [option('no-sugar', 'No sugar', 'بدون سكر'), option('oat', 'Oat milk', 'حليب الشوفان')],
  },
  { id: 'chicken', name: 'Chicken Shawarma', nameAr: 'شاورما دجاج', options: [] },
  { id: 'beef', name: 'Beef Shawarma', nameAr: 'شاورما لحم', options: [] },
  { id: 'mint', name: 'Lemon and Mint', nameAr: 'ليمون ونعناع', options: [] },
  { id: 'kunafa', name: 'Kunafa', nameAr: 'كنافة', options: [] },
]
const read = (text: string) => readOrder(text, menu)

describe('an order said in words', () => {
  it('counts, splits off the one that differs and asks which shawarma', () => {
    expect(read('two lattes, one without sugar, and a shawarma')).toEqual({
      lines: [
        { dishId: 'latte', qty: 1, optionIds: [] },
        { dishId: 'latte', qty: 1, optionIds: ['no-sugar'] },
      ],
      asks: [{ said: 'shawarma', qty: 1, dishIds: ['chicken', 'beef'] }],
      unread: [],
      allergy: false,
    })
  })

  it('reads Arabic, with pairs and Arabic digits', () => {
    expect(read('اثنين لاتيه بدون سكر و ٣ كنافة').lines).toEqual([
      { dishId: 'latte', qty: 2, optionIds: ['no-sugar'] },
      { dishId: 'kunafa', qty: 3, optionIds: [] },
    ])
    expect(read('كنافتين').lines).toEqual([{ dishId: 'kunafa', qty: 2, optionIds: [] }])
  })

  it('takes a whole name that has "and" in it', () => {
    expect(read('a lemon and mint and an oat milk latte').lines[0]).toEqual({
      dishId: 'mint',
      qty: 1,
      optionIds: [],
    })
  })

  it('hands back what it cannot place, and invents no dish', () => {
    const found = read('a latte extra hot, and a pizza')
    expect(found.lines).toEqual([{ dishId: 'latte', qty: 1, optionIds: [] }])
    expect(found.unread).toEqual([
      { said: 'extra hot', dishId: 'latte' },
      { said: 'a pizza', dishId: 'latte' },
    ])
  })

  it('never acts on an allergy', () => {
    const found = read('a kunafa, she is allergic to nuts')
    expect(found.allergy).toBe(true)
    expect(found.lines).toEqual([{ dishId: 'kunafa', qty: 1, optionIds: [] }])
    expect(read('حساسية من المكسرات').allergy).toBe(true)
    expect(read('a latte no dairy').allergy).toBe(true)
  })
})
