import {
  catalogApi,
  identityApi,
  type LibraryAddition,
  libraryApi,
  setupApi,
  stockApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { approveLibraryPictures } from '../../../test/library-photos.ts'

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
  options: true,
  groups: [],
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
  it('brings names, description, allergens, calories and a recipe', async () => {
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
      // No photo of this dish exists yet, and nothing is drawn in its place.
      picture: null,
    })
    expect(item.descriptionAr).toContain('موتزاريلا')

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

  it('gives ten well-known dishes a picture, both names, allergens and a recipe with no upload', async () => {
    const { company, brandId, menuId } = await venue()
    const keys = [
      'margherita',
      'hummus',
      'falafel',
      'chicken-shawarma-sandwich',
      'chicken-biryani',
      'chicken-machboos',
      'classic-beef-burger',
      'caesar-salad',
      'karak-tea',
      'kunafa',
    ]
    // The seller's approved pictures of these dishes are in storage.
    await approveLibraryPictures(t.app.services.config.dataDir, keys)
    const result = await company.owner.call(libraryApi.add, { body: addition(brandId, menuId, keys) })
    expect(result.added.map((a) => a.key)).toEqual(keys)
    expect(result.recipes).toBe(10)

    const items = await company.owner.call(catalogApi.listItems)
    expect(items).toHaveLength(10)
    for (const item of items) {
      expect(item.picture?.fileId, item.name).toBeTruthy()
      expect(item.nameAr, item.name).toMatch(/\p{Script=Arabic}/u)
    }
    expect(items.find((i) => i.name === 'Margherita pizza')?.allergens).toEqual(['gluten', 'milk'])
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

  it('shows a typical cost and price, and takes the venue’s own cost where it has one', async () => {
    const { company, brandId } = await venue()
    const ask = async () =>
      (await company.owner.call(libraryApi.plan, { body: { brandId, keys: ['cafe-latte'] } })).dishes[0]
    const before = (await ask())?.typical
    expect(before?.costFils).toBeGreaterThan(0)
    expect(before?.priceFils).toBeGreaterThan(before?.costFils ?? 0)
    expect(before?.ownCosts).toBe(false)
    // Milk bought at far less than the example.
    await company.owner.call(setupApi.runImport, {
      body: {
        kind: 'ingredients',
        apply: true,
        rows: [{ name: 'Milk', unit: 'l', openingQty: '10', openingPrice: '0.50' }],
      },
    })
    const after = (await ask())?.typical
    expect(after?.costFils).toBeLessThan(before?.costFils ?? 0)
    // The coffee is still an example.
    expect(after?.ownCosts).toBe(false)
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

  it('leaves the brand’s menu alone for a manager of one branch', async () => {
    const { company, brandId, menuId } = await venue()
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    const local = await t.person(company, 'manager', { branchId: company.branchId })
    await expect(
      local.call(libraryApi.add, { body: addition(brandId, menuId, ['hummus']) }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      local.call(libraryApi.applyPhotos, { body: { photos: [{ itemId: newId(), fileId: newId() }] } }),
    ).rejects.toMatchObject({ status: 403 })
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

  it('serves no picture that is not a photo of the library', async () => {
    for (const key of ['drawing-burger-dark-gold', 'shish-taouk', 'nothing']) {
      expect((await t.app.http.inject({ url: `/api/library/pictures/${key}` })).statusCode, key).toBe(404)
    }
  })

  it('fills the item editor with one dish', async () => {
    const { company, brandId } = await venue()
    const filled = await company.owner.call(libraryApi.prefill, { body: { brandId, key: 'shish-taouk' } })
    expect(filled).toMatchObject({
      name: 'Shish taouk',
      tags: ['garlic'],
      pictureOrigin: null,
      fileId: null,
      itemId: null,
    })
  })
})

describe('sizes, extras and things to leave out', () => {
  const groupsOfItem = async (company: TestCompany, itemId: string) => {
    const item = await company.owner.call(catalogApi.getItem, { params: { id: itemId } })
    const all = await company.owner.call(catalogApi.listGroups)
    return item.groupIds.map((id) => all.find((g) => g.id === id))
  }

  it('come with a dish in both languages, priced as the person left them, with their own recipes', async () => {
    const { company, brandId, menuId } = await venue()
    const plan = await company.owner.call(libraryApi.plan, { body: { brandId, keys: ['cafe-latte'] } })
    expect(plan.groups.map((g) => [g.key, g.existing])).toEqual([
      ['size-coffee', false],
      ['milk', false],
      ['extras-coffee', false],
    ])
    expect(plan.ingredients.map((i) => i.key)).toEqual(expect.arrayContaining(['oat_milk', 'vanilla_syrup']))
    const result = await company.owner.call(libraryApi.add, {
      body: addition(brandId, menuId, ['cafe-latte'], {
        confirmed: true,
        groups: [{ key: 'size-coffee', include: true, prices: { large: 600 } }],
      }),
    })
    // Arabic names everywhere, so the menu can be published at once.
    await company.owner.call(catalogApi.publishMenu, { params: { id: menuId } })
    const [size, milk, extras] = await groupsOfItem(company, result.added[0]?.itemId ?? '')
    expect(size).toMatchObject({ kind: 'size', nameAr: 'الحجم', min: 1, max: 1 })
    expect(size?.options.map((o) => [o.name, o.nameAr, o.priceFils, o.isDefault])).toEqual([
      ['Regular', 'عادي', 0, true],
      ['Large', 'كبير', 600, false],
    ])
    expect(milk?.options.find((o) => o.name === 'Oat milk')).toMatchObject({
      addsAllergens: ['gluten'],
      removesAllergens: ['milk'],
    })
    expect(extras?.options.find((o) => o.name === 'Extra shot')?.calories).toBe(0)

    const stock = await company.owner.call(stockApi.list)
    const id = (name: string) => stock.find((s) => s.name === name)?.id
    const recipeOf = (optionId = '') =>
      company.owner.call(stockApi.recipe, { params: { kind: 'option', id: optionId } })
    expect((await recipeOf(size?.options[1]?.id)).scaleBp).toBe(13_500)
    const oat = await recipeOf(milk?.options.find((o) => o.name === 'Oat milk')?.id)
    expect(oat.lines).toEqual([
      { ingredientId: id('Oat milk'), qty: 200_000, mode: 'add', channels: [] },
      { ingredientId: id('Full fat milk'), qty: 0, mode: 'remove', channels: [] },
    ])
  })

  it('are made once and shared, keeping the venue’s own prices', async () => {
    const { company, brandId } = await venue()
    const first = await company.owner.call(libraryApi.add, { body: addition(brandId, null, ['cafe-latte']) })
    const [size] = await groupsOfItem(company, first.added[0]?.itemId ?? '')
    await company.owner.call(catalogApi.saveGroup, {
      params: { id: size?.id ?? '' },
      body: {
        kind: 'size',
        name: 'Size',
        nameAr: 'الحجم',
        min: 1,
        max: 1,
        options: (size?.options ?? []).map((o) => ({
          ...o,
          removesTag: null,
          priceFils: o.isDefault ? 0 : 900,
        })),
      },
    })
    const plan = await company.owner.call(libraryApi.plan, { body: { brandId, keys: ['cappuccino'] } })
    expect(plan.groups.every((g) => g.existing)).toBe(true)
    expect(plan.groups[0]?.options.map((o) => o.priceFils)).toEqual([0, 900])
    const second = await company.owner.call(libraryApi.add, { body: addition(brandId, null, ['cappuccino']) })
    const [again] = await groupsOfItem(company, second.added[0]?.itemId ?? '')
    expect(again?.id).toBe(size?.id)
    expect(await company.owner.call(catalogApi.listGroups)).toHaveLength(3)
  })

  it('takes onion out of the recipe when a guest leaves it out', async () => {
    const { company, brandId } = await venue()
    const result = await company.owner.call(libraryApi.add, {
      body: addition(brandId, null, ['classic-beef-burger']),
    })
    const groups = await groupsOfItem(company, result.added[0]?.itemId ?? '')
    const without = groups.find((g) => g?.kind === 'remove')
    const onion = without?.options.find((o) => o.name === 'No onion')
    expect(onion).toMatchObject({ nameAr: 'بدون بصل', removesTag: 'onion', priceFils: 0 })
    const recipe = await company.owner.call(stockApi.recipe, {
      params: { kind: 'option', id: onion?.id ?? '' },
    })
    expect(recipe.lines.map((l) => [l.mode, l.qty])).toEqual([['remove', 0]])
  })

  it('can be left off, one group or all of them', async () => {
    const { company, brandId } = await venue()
    const some = await company.owner.call(libraryApi.add, {
      body: addition(brandId, null, ['cafe-latte'], {
        groups: [{ key: 'milk', include: false, prices: {} }],
      }),
    })
    expect((await groupsOfItem(company, some.added[0]?.itemId ?? '')).map((g) => g?.name)).toEqual([
      'Size',
      'Extras',
    ])
    const none = await company.owner.call(libraryApi.add, {
      body: addition(brandId, null, ['margherita'], { options: false }),
    })
    expect(await groupsOfItem(company, none.added[0]?.itemId ?? '')).toEqual([])
  })
})

describe('alcohol and shisha', () => {
  const find = async (company: TestCompany, brandId: string, q: string) =>
    (await company.owner.call(libraryApi.search, { query: { brandId, q } })).dishes.map((d) => d.key)

  it('are neither shown nor added where no branch is licensed', async () => {
    const { company, brandId } = await venue()
    expect(await find(company, brandId, 'mojito')).toEqual(expect.arrayContaining(['virgin-mojito']))
    expect(await find(company, brandId, 'mojito')).not.toContain('mojito')
    expect(await find(company, brandId, 'shisha')).toEqual([])
    for (const key of ['mojito', 'shisha-mint']) {
      await expect(
        company.owner.call(libraryApi.add, { body: addition(brandId, null, ['hummus', key]) }),
      ).rejects.toMatchObject({ code: 'library_no_licence' })
      await expect(company.owner.call(libraryApi.prefill, { body: { brandId, key } })).rejects.toMatchObject({
        code: 'library_no_licence',
      })
    }
    expect(await company.owner.call(catalogApi.listItems)).toEqual([])
  })

  it('are sold only in the licensed branches, to grown-ups', async () => {
    const company = await t.company({ alcoholLicensed: true, shishaLicensed: true })
    const brandId = (await company.owner.call(identityApi.me)).brands[0]?.id ?? ''
    const { id: dry } = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Mall kiosk', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    expect(await find(company, brandId, 'mojito')).toContain('mojito')
    await company.owner.call(libraryApi.add, {
      body: addition(brandId, null, ['mojito', 'shisha-mint', 'hummus'], { recipes: false }),
    })
    const items = await company.owner.call(catalogApi.listItems)
    const byName = Object.fromEntries(items.map((i) => [i.name, i]))
    expect(byName.Mojito).toMatchObject({ type: 'alcohol', minAge: 21, notInBranches: [dry] })
    expect(byName['Mint shisha']).toMatchObject({ type: 'shisha', minAge: 18, notInBranches: [dry] })
    expect(byName.Hummus).toMatchObject({ minAge: null, notInBranches: [] })
  })
})
