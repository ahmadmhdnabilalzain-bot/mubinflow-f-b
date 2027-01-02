import type { GuestItem } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { NOTHING, verdict } from './filter.ts'

const dish = (id: string, extra: Partial<GuestItem> = {}): GuestItem =>
  ({
    id,
    allergens: [],
    allergensKnown: true,
    diets: [],
    groups: [],
    comboSteps: [],
    ...extra,
  }) as unknown as GuestItem
const step = (ids: string[]) => ({
  id: 's',
  name: 'Drink',
  nameAr: null,
  min: 1,
  max: 1,
  choices: ids.map((itemId) => ({ itemId, surchargeFils: 0 })),
})
const of = (...dishes: GuestItem[]) => new Map(dishes.map((d) => [d.id, d]))
const noMilk = { ...NOTHING, without: ['milk' as const] }

describe('what a filtered menu says of a dish', () => {
  it('shows it only when it is known to be without, and asks when nobody checked', () => {
    expect(verdict(dish('a'), of(), noMilk)).toBe('show')
    expect(verdict(dish('a', { allergensKnown: false }), of(), noMilk)).toBe('ask')
    expect(verdict(dish('a', { allergens: ['milk'] }), of(), noMilk)).toBe('hide')
    // Unchecked and marked is still marked.
    expect(verdict(dish('a', { allergens: ['milk'], allergensKnown: false }), of(), noMilk)).toBe('hide')
    expect(verdict(dish('a', { allergensKnown: false }), of(), NOTHING)).toBe('show')
  })

  it('looks through a set meal and every choice of it', () => {
    const latte = dish('latte', { allergens: ['milk'] })
    const water = dish('water')
    const juice = dish('juice', { allergensKnown: false })
    const set = (ids: string[]) => dish('set', { comboSteps: [step(ids)] })
    expect(verdict(set(['latte']), of(latte), noMilk)).toBe('hide')
    expect(verdict(set(['latte', 'water']), of(latte, water), noMilk)).toBe('show')
    expect(verdict(set(['latte', 'juice']), of(latte, juice), noMilk)).toBe('ask')
  })

  it('leaves out a dish where every way of making it adds what is avoided', () => {
    const group = (options: { addsAllergens: string[] }[]) =>
      dish('a', { groups: [{ min: 1, options }] } as unknown as Partial<GuestItem>)
    expect(verdict(group([{ addsAllergens: ['milk'] }]), of(), noMilk)).toBe('hide')
    expect(verdict(group([{ addsAllergens: ['milk'] }, { addsAllergens: [] }]), of(), noMilk)).toBe('show')
  })

  it('keeps to what the venue states for a diet', () => {
    const vegan = { ...NOTHING, diets: ['vegetarian' as const] }
    expect(verdict(dish('a', { diets: ['vegan'] }), of(), vegan)).toBe('show')
    expect(verdict(dish('a'), of(), vegan)).toBe('hide')
    expect(verdict(dish('a', { diets: ['vegetarian'] }), of(), { ...NOTHING, diets: ['halal'] })).toBe('hide')
  })
})
