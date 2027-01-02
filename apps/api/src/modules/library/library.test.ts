import { catalogApi, identityApi, type LibraryAddition, libraryApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function venue() {
  const company = await t.company()
  const me = await company.owner.call(identityApi.me)
  const brandId = me.brands[0]?.id ?? ''
  const { id: menuId } = await company.owner.call(catalogApi.createMenu, {
    body: {
      brandId,
      name: 'Main menu',
      nameAr: 'القائمة الرئيسية',
      channels: [],
      branchIds: null,
      schedule: null,
    },
  })
  return { company, brandId, menuId }
}

const ingredient = async (
  company: TestCompany,
  name: string,
  baseUnit: 'g' | 'ml' | 'pc',
  nameAr?: string,
) => {
  const id = newId()
  await company.owner.call(stockApi.saveIngredient, {
    params: { id },
    body: { name, nameAr: nameAr ?? null, category: 'dry', baseUnit },
  })
  return id
}

const addition = (
  brandId: string,
  menuId: string | null,
  keys: string[],
  more: Partial<LibraryAddition> = {},
): LibraryAddition => ({
  brandId,
  menuId,
  sectionId: null,
  confirmed: false,
  recipes: true,
  ingredients: [],
  dishes: keys.map((key) => ({ key, priceFils: 4_000 })),
  ...more,
})

describe('searching the library', () => {
  it('finds dishes in both languages and says which the brand already has', async () => {
    const { company, brandId } = await venue()
    const search = (q: string) => company.owner.call(libraryApi.search, { query: { brandId, q } })
    expect((await search('humus')).dishes[0]).toMatchObject({ key: 'hummus', itemId: null })
    expect((await search('شاي كرك')).dishes[0]?.key).toBe('karak-tea')
    const all = await search('')
    expect(all.total).toBeGreaterThan(300)
    expect(all.dishes).toHaveLength(60)
  })
})

describe('copying dishes into a menu', () => {
  it('brings names, description, allergens, calories, a picture and a recipe', async () => {
    const { company, brandId, menuId } = await venue()
    const result = await company.owner.call(libraryApi.add, {
      body: addition(brandId, menuId, ['margherita', 'pepperoni-pizza', 'karak-tea']),
    })
    expect(result.added.map((a) => a.key)).toEqual(['margherita', 'pepperoni-pizza', 'karak-tea'])
    expect(result.recipes).toBe(3)
    expect(result.incompleteRecipes).toEqual([])

    const menu = await company.owner.call(catalogApi.getMenu, { params: { id: menuId } })
    expect(menu.sections.map((s) => [s.name, s.nameAr, s.items.map((i) => i.name)])).toEqual([
      ['Main dishes', 'الأطباق الرئيسية', ['Margherita pizza', 'Pepperoni pizza']],
      ['Hot drinks', 'المشروبات الساخنة', ['Karak tea']],
    ])
    const item = await company.owner.call(catalogApi.getItem, {
      params: { id: result.added[0]?.itemId ?? '' },
    })
    expect(item).toMatchObject({
      nameAr: 'بيتزا مارغريتا',
      priceFils: 4_000,
      allergens: ['gluten', 'milk'],
      // A person has to confirm them, which this one has not done yet.
      allergensConfirmed: false,
      diets: ['vegetarian'],
      calories: 1015,
      prepMinutes: 14,
      prepArea: 'pizza',
      picture: { origin: 'own' },
    })
    expect(item.descriptionAr).toContain('موتزاريلا')

    // Both pizzas share the drawing of a main dish, stored once.
    const pizzas = await company.owner.call(catalogApi.listItems)
    const files = new Map(pizzas.map((i) => [i.name, i.picture?.fileId]))
    expect(files.get('Pepperoni pizza')).toBe(files.get('Margherita pizza'))
    expect(files.get('Karak tea')).not.toBe(files.get('Margherita pizza'))

    const recipe = await company.owner.call(stockApi.recipe, {
      params: { kind: 'item', id: item.id },
    })
    const stock = await company.owner.call(stockApi.list)
    const name = new Map(stock.map((i) => [i.id, i]))
    const lines = Object.fromEntries(recipe.lines.map((l) => [name.get(l.ingredientId)?.name, l.qty / 1_000]))
    expect(lines).toEqual({
      'Pizza dough': 250,
      'Tomato sauce': 90,
      Mozzarella: 110,
      'Fresh basil': 3,
      'Olive oil': 8,
      Salt: 2,
    })
    expect(stock.find((i) => i.name === 'Fresh basil')).toMatchObject({ usableBp: 7_000, baseUnit: 'g' })
    expect(recipe.allergens).toEqual(['gluten', 'milk'])
  })

  it('cannot be published until the allergens are confirmed', async () => {
    const { company, brandId, menuId } = await venue()
    await company.owner.call(libraryApi.add, {
      body: addition(brandId, menuId, ['hummus'], { recipes: false }),
    })
    await expect(
      company.owner.call(catalogApi.publishMenu, { params: { id: menuId } }),
    ).rejects.toMatchObject({
      code: 'menu_not_ready',
    })
  })

  it('goes on a published menu only once somebody has confirmed, with their corrections', async () => {
    const { company, brandId, menuId } = await venue()
    await company.owner.call(libraryApi.add, {
      body: addition(brandId, menuId, ['hummus'], { recipes: false, confirmed: true }),
    })
    await company.owner.call(catalogApi.publishMenu, { params: { id: menuId } })
    await expect(
      company.owner.call(libraryApi.add, {
        body: addition(brandId, menuId, ['fattoush'], { recipes: false }),
      }),
    ).rejects.toMatchObject({ code: 'publish_allergens_not_checked' })
    // Nothing of the refused request stays behind.
    expect((await company.owner.call(catalogApi.listItems)).map((i) => i.name)).toEqual(['Hummus'])

    const result = await company.owner.call(libraryApi.add, {
      body: addition(brandId, menuId, [], {
        recipes: false,
        confirmed: true,
        dishes: [{ key: 'panna-cotta', priceFils: 3_000, allergens: ['milk', 'eggs'], calories: 410 }],
      }),
    })
    const item = await company.owner.call(catalogApi.getItem, {
      params: { id: result.added[0]?.itemId ?? '' },
    })
    expect(item).toMatchObject({ allergens: ['milk', 'eggs'], calories: 410, allergensConfirmed: true })
  })

  it('drops a claim that the corrected allergens contradict', async () => {
    const { company, brandId } = await venue()
    const result = await company.owner.call(libraryApi.add, {
      body: addition(brandId, null, [], {
        recipes: false,
        dishes: [{ key: 'hummus', priceFils: 0, allergens: ['sesame', 'milk'] }],
      }),
    })
    const item = await company.owner.call(catalogApi.getItem, {
      params: { id: result.added[0]?.itemId ?? '' },
    })
    expect(item.diets).toEqual(['vegetarian'])
    expect(item.placements).toEqual([])
  })

  it('adds nothing twice, also when two people press at once', async () => {
    const { company, brandId, menuId } = await venue()
    const add = () =>
      company.owner.call(libraryApi.add, { body: addition(brandId, menuId, ['falafel'], { recipes: false }) })
    const both = await Promise.all([add(), add()])
    expect(both.flatMap((r) => r.added).map((a) => a.key)).toEqual(['falafel'])
    expect(both.flatMap((r) => r.skipped)).toEqual(['falafel'])
    expect(await company.owner.call(catalogApi.listItems)).toHaveLength(1)
    const found = await company.owner.call(libraryApi.search, { query: { brandId, q: 'falafel' } })
    expect(found.dishes[0]?.itemId).not.toBeNull()
  })
})

describe('joining recipes to the store room', () => {
  it('uses what is there by name and asks about the rest', async () => {
    const { company, brandId } = await venue()
    const sauce = await ingredient(company, 'Tomato sauce', 'g')
    const cheese = await ingredient(company, 'Mozzarella cheese block', 'g', 'جبنة موتزاريلا')
    const own = await ingredient(company, 'Buffalo mozzarella', 'g')
    const plan = await company.owner.call(libraryApi.plan, { body: { brandId, keys: ['margherita'] } })
    const match = Object.fromEntries(plan.ingredients.map((i) => [i.key, i.match]))
    expect(match).toMatchObject({ tomato_sauce: 'sure', mozzarella: 'sure', pizza_dough: 'new' })
    expect(plan.ingredients.find((i) => i.key === 'tomato_sauce')?.candidates[0]?.id).toBe(sauce)
    expect(plan.ingredients.find((i) => i.key === 'mozzarella')?.candidates[0]?.id).toBe(cheese)
    expect(own).toBeTruthy()
    // The ones to ask about come first.
    expect(plan.ingredients[0]?.match).not.toBe('sure')
  })

  it('does not guess where it is unsure', async () => {
    const { company, brandId } = await venue()
    const smoked = await ingredient(company, 'Smoked mozzarella', 'g')
    const body = addition(brandId, null, ['margherita'])
    await expect(company.owner.call(libraryApi.add, { body })).rejects.toMatchObject({
      code: 'library_choose_ingredient',
    })
    expect(await company.owner.call(catalogApi.listItems)).toEqual([])

    const result = await company.owner.call(libraryApi.add, {
      body: {
        ...body,
        ingredients: [
          { key: 'mozzarella', use: smoked },
          { key: 'basil', use: 'leave' },
        ],
      },
    })
    expect(result.incompleteRecipes).toEqual(['margherita'])
    const recipe = await company.owner.call(stockApi.recipe, {
      params: { kind: 'item', id: result.added[0]?.itemId ?? '' },
    })
    expect(recipe.lines.find((l) => l.ingredientId === smoked)?.qty).toBe(110_000)
    expect(recipe.lines).toHaveLength(5)
  })

  it('leaves tap water out of the store room and the recipe', async () => {
    const { company, brandId } = await venue()
    const result = await company.owner.call(libraryApi.add, {
      body: addition(brandId, null, ['americano']),
    })
    expect(result.incompleteRecipes).toEqual([])
    expect((await company.owner.call(stockApi.list)).map((i) => i.name)).toEqual(['Coffee beans'])
  })

  it('turns pieces into grams with the weight of one piece', async () => {
    const { company, brandId } = await venue()
    const eggs = await ingredient(company, 'Eggs', 'g')
    const result = await company.owner.call(libraryApi.add, {
      body: addition(brandId, null, ['cheese-omelette'], {
        ingredients: [{ key: 'egg', use: eggs, gramsPerPiece: 60 }],
      }),
    })
    const recipe = await company.owner.call(stockApi.recipe, {
      params: { kind: 'item', id: result.added[0]?.itemId ?? '' },
    })
    expect(recipe.lines.find((l) => l.ingredientId === eggs)?.qty).toBe(180_000)
  })

  it('makes a second ingredient, with its unit in the name, when the same name counts another way', async () => {
    const { company, brandId } = await venue()
    await ingredient(company, 'Eggs', 'g')
    const result = await company.owner.call(libraryApi.add, {
      body: addition(brandId, null, ['cheese-omelette'], { ingredients: [{ key: 'egg', use: 'create' }] }),
    })
    expect(result.incompleteRecipes).toEqual([])
    const names = (await company.owner.call(stockApi.list)).map((i) => i.name)
    expect(names).toContain('Eggs (pc)')
    // The next dish with eggs takes that one instead of trying to make it again.
    const again = await company.owner.call(libraryApi.add, {
      body: addition(brandId, null, ['shakshuka'], { ingredients: [{ key: 'egg', use: 'create' }] }),
    })
    expect(again.incompleteRecipes).toEqual([])
  })
})

describe('who may, and whose it is', () => {
  it('refuses people without the menu permission', async () => {
    const { company, brandId, menuId } = await venue()
    const cook = await t.person(company, 'kitchen')
    await expect(
      cook.call(libraryApi.add, { body: addition(brandId, menuId, ['hummus']) }),
    ).rejects.toMatchObject({
      status: 403,
    })
    await expect(cook.call(libraryApi.plan, { body: { brandId, keys: ['hummus'] } })).rejects.toMatchObject({
      status: 403,
    })
  })

  it('never reaches into another company', async () => {
    const mine = await venue()
    const theirs = await venue()
    const flour = await ingredient(theirs.company, 'Flour', 'g')
    await expect(
      mine.company.owner.call(libraryApi.add, {
        body: addition(mine.brandId, null, ['regag'], { ingredients: [{ key: 'flour', use: flour }] }),
      }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      mine.company.owner.call(libraryApi.add, { body: addition(theirs.brandId, null, ['hummus']) }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      mine.company.owner.call(libraryApi.add, { body: addition(mine.brandId, theirs.menuId, ['hummus']) }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('serves the drawings to anybody and nothing else', async () => {
    const drawing = await t.app.http.inject({ url: '/api/library/pictures/drawing-main' })
    expect(drawing.statusCode).toBe(200)
    expect(drawing.headers['content-type']).toContain('image/svg+xml')
    expect((await t.app.http.inject({ url: '/api/library/pictures/nothing' })).statusCode).toBe(404)
  })

  it('fills the item editor with one dish and its picture', async () => {
    const { company, brandId } = await venue()
    const filled = await company.owner.call(libraryApi.prefill, { body: { brandId, key: 'shish-taouk' } })
    expect(filled).toMatchObject({
      name: 'Shish taouk',
      tags: ['garlic'],
      pictureOrigin: 'own',
      itemId: null,
    })
    expect((await t.app.http.inject({ url: `/api/files/${filled.fileId}` })).statusCode).toBe(200)
  })
})
