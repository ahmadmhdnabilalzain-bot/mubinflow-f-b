import { ItemInput, type LibraryAdded, type LibraryAddition } from '@mubinflow/contracts'
import {
  dietsAllowed,
  factsOf,
  groupsOf,
  ingredientOf,
  type LibraryDish,
  type LibraryGroup,
  matchIngredient,
} from '@mubinflow/dish-library'
import { SERVING } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { addLibraryItem, libraryItems, lockMenus } from '../../catalog/index.ts'
import { saveIngredient, saveRecipe } from '../../stock/index.ts'
import { type Chosen, COURSE_SECTIONS, ingredientsOf, optionRecipe, recipeFor } from '../domain/plan.ts'
import { dishOf, ownIngredients } from './dishes.ts'
import { type Licences, licencesOf, requireLicence, withoutLicence } from './licences.ts'
import { ensureGroups } from './options.ts'
import { pictureFile } from './pictures.ts'
import { libraryPhoto } from './shared.ts'

type Addition = z.output<typeof LibraryAddition>

/**
 * The venue's ingredient for each one the recipes call for: the person's answer, else the sure match, else a new one.
 * Where it is unsure and nobody answered, nothing is guessed.
 */
export async function chooseIngredients(
  ctx: Ctx,
  dishes: readonly LibraryDish[],
  groups: readonly LibraryGroup[],
  input: Pick<Addition, 'ingredients'>,
  /** Where nobody can be asked, something similar is not taken and a new ingredient is made. */
  unsure: 'ask' | 'create' = 'ask',
) {
  const own = await ownIngredients(ctx)
  const answers = new Map(input.ingredients.map((c) => [c.key, c]))
  const chosen = new Map<string, Chosen>()
  let created = 0
  for (const key of ingredientsOf(dishes, groups)) {
    const of = ingredientOf(key)
    const answer = answers.get(key)
    const found = matchIngredient(of, own)
    let use = answer?.use
    if (!use) {
      if (found.kind === 'unsure' && unsure === 'ask') {
        throw invalid('library_choose_ingredient', `Say which ingredient is ${of.name}`, { about: of.name })
      }
      use = found.kind === 'sure' ? (found.candidates[0]?.id ?? 'leave') : 'create'
    }
    if (use === 'leave') continue
    const gramsPerPiece = answer?.gramsPerPiece ?? null
    if (use !== 'create') {
      const pick = own.find((o) => o.id === use)
      if (!pick) throw notFound('Ingredient')
      chosen.set(key, { own: pick, gramsPerPiece })
      continue
    }
    // Somebody may have typed the same name in meanwhile, or the store room counts it another way. Then the new one
    // carries its unit in its name, and is the one taken the next time.
    const named = (name: string) => own.find((o) => o.name.toLowerCase() === name.toLowerCase())
    const withUnit = `${of.name} (${of.unit})`
    const plain = named(of.name)
    const held = [plain, named(withUnit)].find((o) => o?.baseUnit === of.unit)
    if (held) {
      chosen.set(key, { own: held, gramsPerPiece })
      continue
    }
    ctx.require('stock.manage')
    const id = ctx.newId()
    const name = plain ? withUnit : of.name
    await saveIngredient(ctx, id, {
      name,
      nameAr: of.nameAr,
      category: of.category,
      baseUnit: of.unit,
      usableBp: of.usableBp,
      allergens: [...of.allergens],
      // Recipe marks read this: a dish that uses it is marked as holding pork wherever it is sold.
      containsPork: of.sources.includes('pork'),
    })
    const made = { id, name, nameAr: of.nameAr, baseUnit: of.unit }
    own.push(made)
    chosen.set(key, { own: made, gramsPerPiece })
    created += 1
  }
  return { chosen, created }
}

async function itemValues(
  ctx: Ctx,
  licences: Licences,
  dish: LibraryDish,
  wanted: Addition['dishes'][number],
  input: Addition,
  groupIds: string[],
) {
  const facts = factsOf(dish)
  const picture = libraryPhoto(ctx.services.config.dataDir, dish)
  const allergens = wanted.allergens ?? facts.allergens
  return ItemInput.parse({
    brandId: input.brandId,
    name: dish.name,
    nameAr: dish.nameAr,
    description: dish.description,
    descriptionAr: dish.descriptionAr,
    type: facts.type,
    soldBy: 'portion',
    priceFils: wanted.priceFils,
    vatCategory: 'S',
    prepArea: dish.prepArea,
    picture: picture && {
      fileId: await pictureFile(ctx, picture),
      origin: picture.kind,
      credit: picture.credit,
    },
    allergens,
    allergensConfirmed: input.confirmed,
    diets: dietsAllowed(facts.diets, allergens),
    tags: facts.tags,
    containsAlcohol: facts.containsAlcohol,
    containsPork: facts.containsPork,
    // Alcohol gets its age from catalog. Either way the guest's phone then asks for ID.
    minAge: facts.type === 'shisha' ? SERVING.shisha.minAge : null,
    calories: wanted.calories ?? facts.calories,
    prepMinutes: dish.prepMinutes,
    barcode: null,
    sku: null,
    notInBranches: withoutLicence(licences, dish),
    groupIds,
    comboSteps: [],
  })
}

export async function addDishes(ctx: Ctx, input: Addition): Promise<LibraryAdded> {
  await lockMenus(ctx)
  const onMenu = await libraryItems(ctx, input.brandId)
  const wanted = [...new Map(input.dishes.map((d) => [d.key, d])).values()]
  const skipped = wanted.filter((d) => onMenu.has(d.key)).map((d) => d.key)
  const fresh = wanted.filter((d) => !onMenu.has(d.key)).map((w) => ({ wanted: w, dish: dishOf(w.key) }))

  const dishes = fresh.map((f) => f.dish)
  await requireLicence(ctx, dishes)
  const licences = await licencesOf(ctx)
  const groups = input.options
    ? await ensureGroups(ctx, dishes, input.groups)
    : { ids: new Map<string, string>(), made: [] }

  const recipes = input.recipes && fresh.length > 0
  if (recipes) ctx.require('stock.recipes')
  const { chosen, created } = recipes
    ? await chooseIngredients(
        ctx,
        dishes,
        groups.made.map((m) => m.group),
        input,
      )
    : { chosen: new Map<string, Chosen>(), created: 0 }

  const result: LibraryAdded = {
    added: [],
    skipped,
    ingredientsCreated: created,
    recipes: 0,
    incompleteRecipes: [],
  }
  for (const { wanted: w, dish } of fresh) {
    const section = COURSE_SECTIONS[dish.course] ?? { name: 'Menu', nameAr: 'القائمة' }
    const place = !input.menuId
      ? null
      : input.sectionId
        ? { menuId: input.menuId, sectionId: input.sectionId }
        : { menuId: input.menuId, ...section }
    const groupIds = groupsOf(dish).flatMap((g) => groups.ids.get(g.key) ?? [])
    const values = await itemValues(ctx, licences, dish, w, input, groupIds)
    const itemId = await addLibraryItem(ctx, dish.key, values, place)
    result.added.push({ key: dish.key, itemId })
    if (!recipes) continue
    const recipe = recipeFor(dish, chosen)
    if (!recipe.complete) result.incompleteRecipes.push(dish.key)
    if (recipe.lines.length === 0) continue
    await saveRecipe(ctx, 'item', itemId, {
      outputQty: 1_000,
      scaleBp: 10_000,
      method: null,
      lines: recipe.lines.map((l) => ({ ...l, mode: 'add', channels: [] })),
    })
    result.recipes += 1
  }
  // Once the items are there that ask them, each new option gets what it adds to or takes from the store room.
  if (recipes) {
    for (const { group, optionIds } of groups.made) {
      for (const option of group.options) {
        const recipe = optionRecipe(option, chosen)
        if (recipe) await saveRecipe(ctx, 'option', optionIds.get(option.key) as string, recipe)
      }
    }
  }
  if (result.added.length > 0) {
    await ctx.audit('library.dishes_added', {
      details: { count: result.added.length, recipes: result.recipes, ingredients: created },
    })
  }
  return result
}
