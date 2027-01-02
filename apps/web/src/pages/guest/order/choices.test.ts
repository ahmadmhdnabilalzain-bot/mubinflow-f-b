import type { GuestItem } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { inBasket, oneLess, oneMore } from './basket.ts'
import { orderable, pickedFrom, quickLine } from './choices.ts'

const option = (id: string, isDefault = false) => ({
  id,
  name: id,
  nameAr: null,
  priceFils: 0,
  isDefault,
  soldOut: false,
  maxQty: 2,
  addsAllergens: [],
  removesAllergens: [],
})
const group = (id: string, min: number, options: ReturnType<typeof option>[]) => ({
  id,
  kind: 'choice',
  name: id,
  nameAr: null,
  min,
  max: 2,
  options,
})
const dish = (over: Partial<Record<keyof GuestItem, unknown>> = {}) =>
  ({
    id: 'karak',
    soldBy: 'portion',
    minQty: null,
    soldOut: false,
    askStaff: null,
    priced: true,
    needsId: false,
    allergens: ['milk'],
    substituteAllergens: [],
    groups: [],
    comboSteps: [],
    ...over,
  }) as unknown as GuestItem

describe('the plus beside a dish', () => {
  it('puts in at once what has nothing to choose, with the fewest it is ordered in', () => {
    expect(quickLine(dish(), [])).toEqual({ menuItemId: 'karak', qty: 1000, options: [] })
    const extras = dish({ minQty: 2, groups: [group('extra', 0, [option('shot'), option('syrup')])] })
    expect(quickLine(extras, [])).toEqual({ menuItemId: 'karak', qty: 2000, options: [] })
  })

  it('opens the dish first when there is a choice, even with a usual answer, or a warning to read', () => {
    const size = group('size', 1, [option('small', true), option('large')])
    expect(quickLine(dish({ groups: [size] }), [])).toBeNull()
    expect(quickLine(dish(), ['milk'])).toBeNull()
    expect(quickLine(dish({ substituteAllergens: ['soy'] }), [])).toBeNull()
    expect(quickLine(dish({ needsId: true }), [])).toBeNull()
    expect(quickLine(dish({ comboSteps: [{ id: 's' }] }), [])).toBeNull()
  })

  it('is not there for what cannot be ordered', () => {
    expect(orderable(dish())).toBe(true)
    for (const over of [{ soldOut: true }, { askStaff: 'market' }, { priced: false }]) {
      expect(orderable(dish(over))).toBe(false)
    }
  })

  it('reads a line back into the sheet, doubles included', () => {
    const item = dish({ groups: [group('extra', 0, [option('shot'), option('syrup')])] })
    expect(pickedFrom(item, [{ optionId: 'shot', qty: 2 }])).toEqual({ extra: ['shot', 'shot'] })
  })
})

describe('plus and minus beside a dish in the basket', () => {
  const line = (key: string, menuItemId: string, qty: number) => ({
    key,
    input: { menuItemId, qty: qty * 1000 },
  })
  const cart = [line('a', 'karak', 1), line('b', 'cake', 1), line('c', 'karak', 2)]

  it('count every line of the dish and change the last one', () => {
    expect(inBasket(cart, 'karak')).toBe(3)
    expect(inBasket(oneMore(cart, 'karak'), 'karak')).toBe(4)
    expect(oneMore(cart, 'karak')[0]?.input.qty).toBe(1000)
  })

  it('stop at twenty, and take the line away below the fewest', () => {
    expect(oneMore([line('a', 'karak', 20)], 'karak')[0]?.input.qty).toBe(20_000)
    expect(oneLess([line('a', 'karak', 2)], 'karak', 2)).toEqual([])
    expect(oneLess(cart, 'karak', 1)[2]?.input.qty).toBe(1000)
  })
})
