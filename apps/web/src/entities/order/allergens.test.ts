import type { SellableItem } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { allergensOf } from './allergens.ts'

const oat = {
  id: 'oat',
  removesAllergens: ['milk', 'tree_nuts'],
  addsAllergens: ['gluten'],
}
const latte = {
  allergens: ['milk', 'tree_nuts'],
  substituteAllergens: ['tree_nuts'],
  groups: [{ id: 'milk', options: [oat] }],
} as unknown as SellableItem

describe('allergens at the till', () => {
  it('keeps what a substitute brought, whatever option is chosen', () => {
    expect(allergensOf(latte, [])).toEqual(['milk', 'tree_nuts'])
    expect(allergensOf(latte, [{ optionId: 'oat', qty: 1 }])).toEqual(['gluten', 'tree_nuts'])
  })
})
