import type { RecipeLine } from '@mubinflow/contracts'
import { allocate, microToFils, toMilli } from '@mubinflow/core'
import { describe, expect, it } from 'vitest'
import {
  type Book,
  fromStock,
  type IngredientFacts,
  price,
  type Recipe,
  unitCosts,
  usableQuantities,
} from './recipes.ts'
import {
  crossings,
  menuGroups,
  priceForTarget,
  returnShare,
  suggestedLevel,
  takeFefo,
  withoutVat,
} from './stock.ts'

const line = (ingredientId: string, qty: number, extra: Partial<RecipeLine> = {}): RecipeLine => ({
  ingredientId,
  qty,
  mode: 'add',
  channels: [],
  ...extra,
})
const facts = (id: string, extra: Partial<IngredientFacts> = {}): IngredientFacts => ({
  id,
  kind: 'bought',
  stocked: false,
  usableBp: 10_000,
  packaging: false,
  baseUnit: 'g',
  ...extra,
})
const recipe = (lines: RecipeLine[], outputQty = 1_000, scaleBp = 10_000): Recipe => ({
  lines,
  outputQty,
  scaleBp,
})

const ingredients = [
  facts('dough'),
  facts('cheese'),
  facts('onion', { usableBp: 8_000 }),
  facts('box', { packaging: true }),
  facts('sauce', { kind: 'prepared' }),
  facts('tomato', { usableBp: 9_000 }),
]
const recipes: Record<string, Recipe> = {
  'item:pizza': recipe([
    line('dough', 250_000),
    line('cheese', 120_000),
    line('onion', 40_000),
    line('sauce', 80_000),
    line('box', 1_000, { channels: ['takeaway'] }),
  ]),
  // 1 kg of sauce from 2 kg of usable tomato.
  'prep:sauce': recipe([line('tomato', 2_000_000)], 1_000_000),
  'option:large': recipe([], 1_000, 15_000),
  'option:cheese': recipe([line('cheese', 50_000)]),
  'option:no_onion': recipe([line('onion', 0, { mode: 'remove' })]),
}
const book: Book = {
  ingredient: (id) => ingredients.find((i) => i.id === id),
  recipe: (kind, id) => recipes[`${kind}:${id}`],
}
const pizza = (options: string[] = [], qty = 1_000, channel?: 'takeaway') =>
  usableQuantities(book, {
    menuItemId: 'pizza',
    qty,
    channel,
    options: options.map((optionId) => ({ optionId, qty: 1 })),
  })

describe('what a sold line uses', () => {
  it('scales for size, adds extras, leaves out what was removed, and packs only takeaway', () => {
    expect(Object.fromEntries(pizza() ?? [])).toEqual({
      dough: 250_000,
      cheese: 120_000,
      onion: 40_000,
      sauce: 80_000,
    })
    expect(Object.fromEntries(pizza(['large', 'cheese', 'no_onion'], 2_000, 'takeaway') ?? [])).toEqual({
      dough: 750_000,
      cheese: 460_000,
      sauce: 240_000,
      box: 2_000,
    })
  })

  it('gives a swapped ingredient the amount of what it replaces, in that dish and size', () => {
    const drinks: Record<string, Recipe> = {
      'item:cappuccino': recipe([line('beans', 18_000), line('milk', 150_000)]),
      'item:flat_white': recipe([line('beans', 18_000), line('milk', 130_000)]),
      'item:espresso': recipe([line('beans', 18_000)]),
      'option:large': recipe([], 1_000, 13_333),
      'option:small': recipe([], 1_000, 7_500),
      'option:oat': recipe([line('oat', 180_000), line('milk', 0, { mode: 'remove' })]),
      'option:no_milk': recipe([line('milk', 0, { mode: 'remove' })]),
      'option:lettuce': recipe([line('lettuce', 2_000), line('bun', 0, { mode: 'remove' })]),
      'item:burger': recipe([line('bun', 1_000)]),
    }
    const units: Record<string, 'g' | 'ml' | 'pc'> = {
      milk: 'ml',
      oat: 'ml',
      beans: 'g',
      bun: 'pc',
      lettuce: 'g',
    }
    const bar: Book = {
      ingredient: (id) => facts(id, { baseUnit: units[id] ?? 'g' }),
      recipe: (kind, id) => drinks[`${kind}:${id}`],
    }
    const cup = (menuItemId: string, options: string[], qty = 1_000) =>
      Object.fromEntries(
        usableQuantities(bar, {
          menuItemId,
          qty,
          options: options.map((optionId) => ({ optionId, qty: 1 })),
        }) ?? [],
      )
    expect(cup('cappuccino', ['large', 'oat'])).toEqual({ beans: 23_999, oat: 199_995 })
    expect(cup('flat_white', ['small', 'oat'], 2_000)).toEqual({ beans: 27_000, oat: 195_000 })
    // Nothing to replace: the written amount, as for a milk added to an espresso.
    expect(cup('espresso', ['oat'])).toEqual({ beans: 18_000, oat: 180_000 })
    // "No milk" as well takes the dairy out, not the oat drink the guest asked for.
    expect(cup('cappuccino', ['oat', 'no_milk'])).toEqual({ beans: 18_000, oat: 150_000 })
    // Another kind of unit is not the same amount: lettuce for a bun keeps what is written.
    expect(cup('burger', ['lettuce'])).toEqual({ lettuce: 2_000 })
  })

  it('says nothing at all about dishes without a recipe', () => {
    expect(usableQuantities(book, { menuItemId: 'latte', qty: 1_000, options: [] })).toBeNull()
  })

  it('takes prepared items apart, with trimming losses at both levels', () => {
    const out = fromStock(
      book,
      new Map([
        ['sauce', 80_000],
        ['onion', 40_000],
      ]),
    )
    // 80 g of sauce is 160 g of usable tomato, which needs 177.778 g as bought.
    expect(Object.fromEntries(out)).toEqual({ tomato: 177_778, onion: 50_000 })
  })

  it('costs each ingredient and says when one has no price', () => {
    const unit = unitCosts(
      book,
      (id) => ({ tomato: 5_000, cheese: 30_000, dough: 4_000, onion: 3_000 })[id] ?? null,
    )
    expect(unit('sauce').cost).toBe(11_111)
    const result = price(book, pizza() ?? new Map(), unit)
    expect(result.incomplete).toBe(false)
    expect(result.totalMicro).toBe(result.shares.reduce((s, x) => s + x.costMicro, 0))
    expect(price(book, new Map([['box', 1_000]]), unit).incomplete).toBe(true)
  })

  it('refuses a prepared item that contains itself', () => {
    const loop: Book = {
      ingredient: () => facts('a', { kind: 'prepared' }),
      recipe: () => recipe([line('a', 1)]),
    }
    expect(() => unitCosts(loop, () => 1)('a')).toThrow(/loop/i)
    expect(() => fromStock(loop, new Map([['a', 1]]))).toThrow(/loop/i)
  })
})

/** A small repeatable random number generator, so a failing case can be run again. */
const random = (seed: number) => () => {
  seed = (seed * 48_271) % 2_147_483_647
  return seed / 2_147_483_647
}

describe('units and rounding hold for any numbers', () => {
  const next = random(7)
  const int = (max: number) => 1 + Math.floor(next() * max)

  it('converting to base units and back loses nothing', () => {
    for (let i = 0; i < 2_000; i++) {
      const grams = int(5_000_000)
      const kg = `${Math.floor(grams / 1000)}.${String(grams % 1000).padStart(3, '0')}`
      expect(toMilli(kg, 'kg')).toBe(grams * 1_000)
      const dozens = int(100)
      expect(toMilli(dozens, 'dozen')).toBe(dozens * 12_000)
    }
  })

  it('a thousand sales add up to what the movements took, across batches', () => {
    let batches = Array.from({ length: 40 }, (_, i) => ({
      batchId: `b${i}`,
      placeId: i % 3 === 0 ? 'freezer' : 'kitchen',
      qty: int(3_000_000),
      expiresOn: `2027-${String(1 + (i % 12)).padStart(2, '0')}-01`,
      receivedOn: null,
    }))
    const start = batches.reduce((s, b) => s + b.qty, 0)
    let loose = 0
    let used = 0
    for (let i = 0; i < 1_000; i++) {
      const qty = int(90_000)
      used += qty
      const takes = takeFefo(batches, qty, 'kitchen')
      expect(takes.reduce((s, t) => s + t.qty, 0)).toBe(qty)
      for (const take of takes) {
        if (take.batchId === null) loose += take.qty
      }
      batches = batches.map((b) => ({
        ...b,
        qty: b.qty - takes.filter((t) => t.batchId === b.batchId).reduce((s, t) => s + t.qty, 0),
      }))
    }
    expect(batches.every((b) => b.qty >= 0)).toBe(true)
    expect(batches.reduce((s, b) => s + b.qty, 0) - loose).toBe(start - used)
  })

  it('voiding a line in pieces gives back exactly what it took', () => {
    for (let i = 0; i < 500; i++) {
      const taken = int(900_000)
      const pieces = Array.from({ length: int(6) }, () => int(4) * 1_000)
      const lineQty = pieces.reduce((s, p) => s + p, 0)
      let voided = 0
      let back = 0
      for (const piece of pieces) {
        back += returnShare(taken, lineQty, voided, piece)
        voided += piece
      }
      expect(back).toBe(taken)
    }
  })

  it('fils are never lost when a cost is split', () => {
    for (let i = 0; i < 500; i++) {
      const micro = Array.from({ length: int(8) }, () => int(900_000))
      const fils = microToFils(micro.reduce((s, m) => s + m, 0))
      expect(allocate(fils, micro).reduce((s, f) => s + f, 0)).toBe(fils)
    }
  })
})

describe('levels and groups', () => {
  it('takes what expires first, from the usual place first', () => {
    const b = (batchId: string, placeId: string, expiresOn: string) => ({
      batchId,
      placeId,
      qty: 10,
      expiresOn,
      receivedOn: null,
    })
    expect(
      takeFefo(
        [b('late', 'k', '2027-03-01'), b('soon', 'k', '2027-02-01'), b('freezer', 'f', '2027-01-02')],
        15,
        'k',
      ),
    ).toEqual([
      { batchId: 'soon', placeId: 'k', qty: 10 },
      { batchId: 'late', placeId: 'k', qty: 5 },
    ])
    expect(takeFefo([], 5, 'k')).toEqual([{ batchId: null, placeId: 'k', qty: 5 }])
  })

  it('reports crossing a level once, on the way down', () => {
    expect(crossings(6_000, 4_900, 5_000)).toMatchObject({ low: true, depleted: false })
    expect(crossings(4_900, 4_000, 5_000).low).toBe(false)
    expect(crossings(5_000, 4_999, 5_000).low).toBe(true)
    expect(crossings(100, -5, null)).toMatchObject({ depleted: true, low: false })
    expect(crossings(0, -100, null).depleted).toBe(false)
    expect(crossings(-100, 500, null).replenished).toBe(true)
  })

  it('suggests a level, a price and a group', () => {
    expect(suggestedLevel(28_000, 28, 2)).toBe(3_000)
    // AED 9.00 at a 30% target: 30.00 before VAT, 31.50 with VAT.
    expect(priceForTarget(900, 3_000)).toBe(3_150)
    expect(withoutVat(3_150)).toBe(3_000)
    const groups = menuGroups([
      { id: 'a', sold: 50, marginFils: 3_000 },
      { id: 'b', sold: 50, marginFils: 500 },
      { id: 'c', sold: 5, marginFils: 3_000 },
      { id: 'd', sold: 5, marginFils: 200 },
    ])
    expect([...groups.values()]).toEqual(['star', 'popular', 'profitable', 'weak'])
  })
})
