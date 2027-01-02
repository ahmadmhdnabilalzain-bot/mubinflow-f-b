import { existsSync } from 'node:fs'
import path from 'node:path'
import { ALLERGENS, DIETS, PREP_AREAS } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import {
  artKeyOf,
  artRule,
  COURSES,
  CUISINES,
  DISHES,
  drawingOf,
  factsOf,
  groupsOf,
  INGREDIENTS,
  ingredientOf,
  inOwnUnit,
  libraryDish,
  matchIngredient,
  pictureOf,
  SHAPE_NAMES,
  searchDishes,
} from '../src/index.ts'

const ARABIC = /\p{Script=Arabic}/u

describe('every ingredient of the library', () => {
  it('has a key of its own, names in both languages and sensible figures', () => {
    expect(new Set(INGREDIENTS.map((i) => i.key)).size).toBe(INGREDIENTS.length)
    for (const i of INGREDIENTS) {
      expect(i.key, i.key).toMatch(/^[a-z][a-z0-9_]*$/)
      expect(i.nameAr, i.key).toMatch(ARABIC)
      expect(i.kcal, i.key).toBeGreaterThanOrEqual(0)
      expect(i.kcal, i.key).toBeLessThanOrEqual(900)
      expect(i.usableBp, i.key).toBeGreaterThanOrEqual(1_000)
      expect(i.usableBp, i.key).toBeLessThanOrEqual(10_000)
      for (const a of i.allergens) expect(ALLERGENS, i.key).toContain(a)
    }
  })

  it('has a name of its own, so that the store room cannot take one for another', () => {
    const names = INGREDIENTS.map((i) => i.name.toLowerCase())
    expect(names.filter((n, at) => names.indexOf(n) !== at)).toEqual([])
    const arabic = INGREDIENTS.map((i) => i.nameAr)
    expect(arabic.filter((n, at) => arabic.indexOf(n) !== at)).toEqual([])
  })

  it('is used by at least one dish', () => {
    const used = new Set(DISHES.flatMap((d) => d.recipe.map((l) => l.ingredient)))
    // Kept for venues to be matched against, not in a starter recipe.
    const spare = INGREDIENTS.filter((i) => !used.has(i.key)).map((i) => i.key)
    expect(spare.length, spare.join(', ')).toBeLessThan(25)
  })
})

describe('every dish of the library', () => {
  it('is at least three hundred, each once', () => {
    expect(DISHES.length).toBeGreaterThanOrEqual(300)
    const twice = (values: string[]) => values.filter((v, i) => values.indexOf(v) !== i)
    expect(twice(DISHES.map((d) => d.key))).toEqual([])
    expect(twice(DISHES.map((d) => d.name.toLowerCase()))).toEqual([])
    expect(twice(DISHES.map((d) => d.nameAr))).toEqual([])
  })

  it('covers every course and the cuisines venues here sell', () => {
    expect(new Set(DISHES.map((d) => d.course))).toEqual(new Set(COURSES))
    expect(new Set(DISHES.map((d) => d.cuisine))).toEqual(new Set(CUISINES))
  })

  it.each(DISHES.map((d) => [d.key, d] as const))('%s is complete and consistent', (key, d) => {
    expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    expect(d.name.length).toBeLessThanOrEqual(60)
    expect(d.nameAr).toMatch(ARABIC)
    expect(d.description.length).toBeGreaterThan(3)
    expect(d.description).not.toMatch(ARABIC)
    expect(d.descriptionAr).toMatch(ARABIC)
    expect(PREP_AREAS).toContain(d.prepArea)
    expect(d.prepMinutes).toBeGreaterThanOrEqual(1)
    expect(d.prepMinutes).toBeLessThanOrEqual(45)
    expect(d.recipe.length).toBeGreaterThan(0)
    for (const line of d.recipe) {
      const of = ingredientOf(line.ingredient)
      expect(line.qty, `${key}: ${line.ingredient}`).toBeGreaterThan(0)
      // Grams and millilitres of one portion; pieces stay small.
      expect(line.qty, `${key}: ${line.ingredient}`).toBeLessThanOrEqual(
        of.unit === 'pc' ? 6 : of.category === 'alcohol' ? 750 : 600,
      )
    }
    const used = d.recipe.map((l) => l.ingredient)
    expect(new Set(used).size, `${key} lists an ingredient twice`).toBe(used.length)

    const facts = factsOf(d)
    for (const diet of facts.diets) expect(DIETS).toContain(diet)
    // The same rule the catalog refuses a menu for.
    if (facts.containsPork) expect(facts.diets).not.toContain('vegetarian')
    if (facts.diets.includes('vegan')) {
      for (const a of ['milk', 'eggs', 'fish', 'crustaceans', 'molluscs'] as const) {
        expect(facts.allergens).not.toContain(a)
      }
    }
    if (facts.diets.includes('vegetarian')) {
      for (const a of ['fish', 'crustaceans', 'molluscs'] as const) expect(facts.allergens).not.toContain(a)
    }
    if (facts.diets.includes('gluten_free')) expect(facts.allergens).not.toContain('gluten')
    if (facts.diets.includes('dairy_free')) expect(facts.allergens).not.toContain('milk')
    if (d.course === 'shisha') expect(facts.calories).toBe(0)
    else {
      // Water and plain tea have next to none; nothing on a plate is a whole day's food.
      expect(facts.calories, key).toBeGreaterThanOrEqual(0)
      expect(facts.calories, key).toBeLessThanOrEqual(1_900)
    }
    expect(facts.containsAlcohol).toBe(d.course === 'cocktail')

    const picture = pictureOf(d)
    expect(picture.licence).not.toBe('')
    expect(picture.source).not.toBe('')
    if (picture.file) {
      expect(picture.credit).toBeTruthy()
      expect(existsSync(path.join(import.meta.dirname, '../pictures', picture.file))).toBe(true)
    }
  })
})

describe('the drawings', () => {
  it('have one chosen on purpose for every dish, and each of them draws', () => {
    const without = DISHES.filter((d) => !artRule(d)).map((d) => d.key)
    expect(without).toEqual([])
    for (const dish of DISHES) {
      const svg = drawingOf(artKeyOf(dish))
      expect(svg, dish.key).toContain('</svg>')
      expect(svg, dish.key).not.toMatch(/undefined|NaN/)
    }
  })

  it('tell a kebab, a burger and a salad apart, and use every shape', () => {
    const shape = (key: string) =>
      artRule(libraryDish(key) as NonNullable<ReturnType<typeof libraryDish>>)?.[0]
    expect([shape('kofta-kebab'), shape('classic-beef-burger'), shape('greek-salad')]).toEqual([
      'kofta',
      'burger',
      'salad',
    ])
    const used = new Set(DISHES.map((d) => artRule(d)?.[0]))
    expect(SHAPE_NAMES.filter((s) => !used.has(s))).toEqual([])
    expect(new Set(DISHES.map(artKeyOf)).size).toBeGreaterThan(200)
  })

  it('do not show the wrong thing on top', () => {
    const art = (key: string) => artRule(libraryDish(key) as NonNullable<ReturnType<typeof libraryDish>>)
    expect(art('salmon-teriyaki')?.[0]).toBe('fillet')
    expect(art('egg-biryani')?.[2]).toBe('white')
    expect(art('grilled-chicken-breast')?.[0]).toBe('fillet')
  })

  it('refuses a key that names no drawing', () => {
    expect(drawingOf('drawing-burger-dark')).toBeUndefined()
    expect(drawingOf('drawing-constructor-dark-gold')).toBeUndefined()
    expect(drawingOf('hummus')).toBeUndefined()
  })
})

describe('facts worked out from the recipe', () => {
  const facts = (key: string) => factsOf(libraryDish(key) as NonNullable<ReturnType<typeof libraryDish>>)

  it('says what a margherita holds', () => {
    // 250 g dough at 240, 90 g tomato sauce at 45, 110 g mozzarella at 280, 3 g basil at 23, 8 ml oil at 820.
    expect(facts('margherita').calories).toBe(Math.round(600 + 40.5 + 308 + 0.69 + 65.6))
    expect(facts('margherita')).toMatchObject({
      type: 'food',
      allergens: ['gluten', 'milk'],
      diets: ['vegetarian'],
      containsPork: false,
    })
  })

  it('marks pork, alcohol and what cannot be claimed', () => {
    expect(facts('pork-bacon-burger').containsPork).toBe(true)
    expect(facts('mojito')).toMatchObject({ type: 'alcohol', containsAlcohol: true, diets: [] })
    expect(facts('panna-cotta').diets).toEqual([])
    expect(facts('hummus').diets).toEqual(['vegetarian', 'vegan'])
    expect(facts('shisha-mint')).toMatchObject({ type: 'shisha', calories: 0, allergens: [] })
  })
})

describe('the search', () => {
  const first = (text: string) => searchDishes(text)[0]?.key

  it('finds dishes while they are typed, in both languages', () => {
    expect(first('marg')).toBeDefined()
    expect(searchDishes('marg').map((d) => d.key)).toContain('margherita')
    expect(first('حمص')).toBe('hummus')
    expect(first('الحمّص')).toBe('hummus')
    expect(first('شاي كرك')).toBe('karak-tea')
  })

  it('forgives mistakes and other spellings', () => {
    expect(first('humus')).toBe('hummus')
    expect(first('shwarma chiken')).toMatch(/^chicken-shawarma/)
    expect(first('briyani')).toMatch(/biryani/)
    expect(first('capuccino')).toBe('cappuccino')
    expect(first('flatwhite')).toBe('flat-white')
    expect(first('knafeh')).toBe('kunafa')
    expect(first('tabouli')).toBe('tabbouleh')
    expect(searchDishes('margarita').map((d) => d.key)).toEqual(
      expect.arrayContaining(['margherita', 'margarita-cocktail']),
    )
    expect(first('مجبوس دجاج')).toBe('chicken-machboos')
  })

  it('keeps to the course asked for and finds nothing for nonsense', () => {
    expect(searchDishes('mint', { course: 'shisha' }).every((d) => d.course === 'shisha')).toBe(true)
    expect(searchDishes('qqqqzzzz')).toEqual([])
    expect(searchDishes('')).toHaveLength(DISHES.length)
  })
})

describe('matching a venue’s own ingredients', () => {
  const own = (name: string, nameAr: string | null = null, baseUnit: 'g' | 'ml' | 'pc' = 'g') => ({
    id: name,
    name,
    nameAr,
    baseUnit,
  })

  it('is sure only about the same name in the same unit', () => {
    const pantry = [own('Tomatoes'), own('Mozzarella cheese'), own('Lemons', null, 'g'), own('Rice')]
    expect(matchIngredient(ingredientOf('tomato'), pantry)).toMatchObject({ kind: 'sure' })
    expect(matchIngredient(ingredientOf('mozzarella'), pantry).kind).toBe('unsure')
    expect(matchIngredient(ingredientOf('rice'), pantry).candidates[0]?.name).toBe('Rice')
    expect(matchIngredient(ingredientOf('saffron'), pantry)).toEqual({ kind: 'new', candidates: [] })
    expect(matchIngredient(ingredientOf('tomato'), [own('Fresh produce', 'طماطم')]).kind).toBe('sure')
    // Eggs are counted in the library; a venue that weighs them is asked.
    expect(matchIngredient(ingredientOf('egg'), [own('Eggs', null, 'g')]).kind).toBe('unsure')
  })

  it('takes either of two with the very same name', () => {
    const twice = [
      { ...own('Parsley'), id: 'b' },
      { ...own('Parsley'), id: 'a' },
    ]
    expect(matchIngredient(ingredientOf('parsley'), twice)).toMatchObject({
      kind: 'sure',
      candidates: [{ id: 'a' }, { id: 'b' }],
    })
  })

  it('does not ask about what is plainly something else', () => {
    const pantry = [own('Olive oil', 'زيت زيتون', 'ml'), own('Tomato sauce')]
    expect(matchIngredient(ingredientOf('oil'), pantry).kind).toBe('new')
    expect(matchIngredient(ingredientOf('tomato'), pantry).kind).toBe('new')
    expect(matchIngredient(ingredientOf('oil'), [own('Frying oil', null, 'ml')]).kind).toBe('sure')
    expect(matchIngredient(ingredientOf('oil'), [own('Oil (drum)', null, 'ml')]).kind).toBe('unsure')
  })

  it('turns pieces into grams only when it knows the weight of one', () => {
    expect(inOwnUnit(2, 'pc', 'g', 55)).toBe(110)
    expect(inOwnUnit(100, 'g', 'pc', 50)).toBe(2)
    expect(inOwnUnit(100, 'g', 'ml', null)).toBe(100)
    expect(inOwnUnit(1, 'pc', 'g', null)).toBeNull()
  })
})

describe('sizes, extras and things to leave out', () => {
  const groups = (key: string) => groupsOf(libraryDish(key) as NonNullable<ReturnType<typeof libraryDish>>)
  const kinds = (key: string) => groups(key).map((g) => g.key)

  it('come with the dishes that usually have them', () => {
    expect(kinds('cafe-latte')).toEqual(['size-coffee', 'milk', 'extras-coffee'])
    expect(kinds('margherita')).toEqual(['size-pizza', 'extras-pizza'])
    expect(kinds('orange-juice')).toEqual(['size-juice'])
    expect(kinds('lemon-mint')).toEqual(['size-juice', 'without-ice-sugar'])
    expect(kinds('classic-beef-burger')).toEqual([
      'extras-burger',
      'without-onion-tomato-lettuce-pickles-mayonnaise',
    ])
    expect(kinds('butter-chicken')).toEqual([])
    expect(kinds('chicken-biryani')).toEqual(['spice'])
    expect(kinds('ribeye-steak')).toEqual(['doneness'])
    expect(kinds('shisha-mint')).toEqual(['shisha-head', 'extras-shisha'])
  })

  it('never claim that another milk takes the milk out when something else holds it', () => {
    const oat = (key: string) =>
      groups(key)
        .flatMap((g) => g.options)
        .find((o) => o.key === 'oat_milk')
    expect(oat('cappuccino')?.removesAllergens).toEqual(['milk'])
    // The chocolate sauce of a mocha has milk in it.
    expect(oat('mocha')?.removesAllergens).toEqual([])
    expect(kinds('mocha')).toContain('milk-mixed')
  })

  it('are complete for every dish, and one key always means one group', () => {
    const seen = new Map<string, string>()
    for (const dish of DISHES) {
      for (const group of groupsOf(dish)) {
        expect(group.nameAr).toMatch(ARABIC)
        expect(group.options.length).toBeGreaterThan(0)
        for (const o of group.options) {
          expect(o.nameAr, `${group.key}.${o.key}`).toMatch(ARABIC)
          expect(o.priceFils).toBeGreaterThanOrEqual(0)
          for (const line of o.adds) ingredientOf(line.ingredient)
          for (const key of o.removes) ingredientOf(key)
        }
        if (group.kind === 'size' || group.kind === 'choice') {
          expect(
            group.options.filter((o) => o.isDefault),
            group.key,
          ).toHaveLength(1)
        }
        const same = JSON.stringify(group)
        expect(seen.get(group.key) ?? same, group.key).toBe(same)
        seen.set(group.key, same)
      }
    }
  })
})
