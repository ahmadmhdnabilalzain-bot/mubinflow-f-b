import { describe, expect, it } from 'vitest'
import { type NamedDish, nameHints } from './name-hints.ts'

const dish = (id: string, name: string, nameAr: string | null, more: Partial<NamedDish> = {}): NamedDish => ({
  id,
  name,
  nameAr,
  allergens: [],
  ...more,
})
const codes = (dishes: NamedDish[]) => nameHints(dishes).map((h) => `${h.id}:${h.code}`)

describe('hints about names before publishing', () => {
  it('says nothing about names that are each their own', () => {
    expect(codes([dish('a', 'Fattoush', 'فتوش'), dish('b', 'Tabbouleh', 'تبولة')])).toEqual([])
  })

  it('tells of one Arabic name on two dishes, loudest where their allergens differ', () => {
    const found = nameHints([
      dish('a', 'Green salad', 'سلطة خيار'),
      dish('b', 'Cucumber salad', 'سَلطة خيار'),
      dish('c', 'Garden plate', 'طبق'),
      dish('d', 'Mutabbal', 'الطبق', { allergens: ['sesame'] }),
    ])
    expect(found.map((h) => h.code)).toEqual(['name_ar_shared_allergens', 'name_ar_shared'])
    expect(found[0]).toMatchObject({ id: 'd', other: 'Garden plate', severity: 'warning' })
  })

  it('tells of one English name on two dishes', () => {
    expect(codes([dish('a', 'Mixed grill', 'مشاوي'), dish('b', 'Mixed Grill', 'مشكل')])).toEqual([
      'b:name_shared',
    ])
  })

  it("tells of a dish that carries another dish's Arabic name", () => {
    expect(codes([dish('a', 'Tabbouleh', 'فتوش')])).toEqual(['a:name_not_fitting'])
  })

  it('tells of likely misspellings and of one dish spelled two ways', () => {
    expect(codes([dish('a', 'Your choises', 'خيار'), dish('b', 'Ceaser salad', 'سيزر')])).toEqual([
      'a:misspelled',
      'b:misspelled',
    ])
    expect(codes([dish('a', 'Hummus', 'حمص'), dish('b', 'Hommos with meat', 'حمص باللحم')])).toEqual([
      'b:spelled_two_ways',
    ])
  })

  it('does not call ordinary words misspelled', () => {
    const names = ['Chicken burgers', 'Salted caramel', 'Mint lemonade', 'Karak tea', 'Sea bass']
    expect(codes(names.map((n, i) => dish(String(i), n, null)))).toEqual([])
  })

  it('tells of numbers used twice, missing or out of order', () => {
    const n = (id: string, dishNumber?: number) => dish(id, `Dish ${id}`, null, { dishNumber })
    expect(codes([n('a', 1), n('b', 1), n('c'), n('d', 5), n('e', 3)])).toEqual([
      'b:number_repeated',
      'c:number_missing',
      'e:number_out_of_order',
    ])
  })
})
