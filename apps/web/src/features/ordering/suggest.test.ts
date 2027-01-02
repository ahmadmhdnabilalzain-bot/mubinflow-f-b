import type { SellableItem } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { suggestionsFor } from './suggest.ts'

const dish = (id: string, extra: Partial<SellableItem> = {}) =>
  ({
    id,
    allergens: [],
    substituteAllergens: [],
    groups: [],
    soldOut: false,
    remaining: null,
    ...extra,
  }) as unknown as SellableItem

const menu = (...all: SellableItem[]) => new Map(all.map((i) => [i.id, i]))

describe('what is suggested after a dish', () => {
  const coffee = dish('coffee', { upsellIds: ['cake', 'nuts', 'gone', 'none', 'water', 'juice', 'tea'] })
  const items = menu(
    coffee,
    dish('cake', { allergens: ['gluten'] }),
    dish('nuts', { allergens: ['tree_nuts'] }),
    dish('gone', { soldOut: true }),
    dish('none', { remaining: 0 }),
    dish('water'),
    dish('juice'),
    dish('tea'),
  )
  const ids = (given: Parameters<typeof suggestionsFor>[2]) =>
    suggestionsFor('coffee', items, given).map((i) => i.id)

  it('is at most three of what can be sold now', () => {
    expect(ids({ allergies: [], taken: [] })).toEqual(['cake', 'nuts', 'water'])
  })

  it('never holds something the guest is allergic to', () => {
    expect(ids({ allergies: ['gluten', 'tree_nuts'], taken: [] })).toEqual(['water', 'juice', 'tea'])
  })

  it('leaves out what is ordered already', () => {
    expect(ids({ allergies: [], taken: ['cake', 'water'] })).toEqual(['nuts', 'juice', 'tea'])
  })

  it('also looks at what a usual choice brings, such as the milk', () => {
    const latte = dish('latte', {
      groups: [
        {
          id: 'milk',
          min: 1,
          max: 1,
          options: [
            { id: 'full', isDefault: true, soldOut: false, addsAllergens: ['milk'], removesAllergens: [] },
          ],
        },
      ] as never,
    })
    const both = menu(dish('cake', { upsellIds: ['latte'] }), latte)
    expect(suggestionsFor('cake', both, { allergies: ['milk'], taken: [] })).toEqual([])
    expect(suggestionsFor('cake', both, { allergies: [], taken: [] })).toHaveLength(1)
  })
})

describe('what the till has learned from the orders', () => {
  const coffee = dish('coffee', { upsellIds: ['water'] })
  const items = menu(coffee, dish('water'), dish('cake'), dish('nuts', { allergens: ['tree_nuts'] }))

  it('follows what the owner chose, and is held to the same checks', () => {
    const found = suggestionsFor('coffee', items, {
      allergies: ['tree_nuts'],
      taken: [],
      learned: ['water', 'nuts', 'cake'],
    })
    expect(found.map((d) => d.id)).toEqual(['water', 'cake'])
  })
})
