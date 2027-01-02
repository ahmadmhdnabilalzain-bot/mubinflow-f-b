import type {
  LibraryCard,
  LibraryDishDetail,
  LibraryOwnIngredient,
  LibraryPlan,
  LibraryPrefill,
} from '@mubinflow/contracts'
import {
  type Course,
  factsOf,
  ingredientOf,
  type LibraryDish,
  libraryDish,
  matchIngredient,
  searchDishes,
} from '@mubinflow/dish-library'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { libraryItems } from '../../catalog/index.ts'
import { getBranch, listBranches } from '../../identity/index.ts'
import { boughtCosts, ingredientIndex } from '../../stock/index.ts'
import { ingredientsOf } from '../domain/plan.ts'
import { typicalFigures } from '../domain/typical.ts'
import { licencesOf, mayOffer, requireLicence } from './licences.ts'
import { planGroups } from './options.ts'
import { pictureFile } from './pictures.ts'
import { libraryPhoto } from './shared.ts'

export function dishOf(key: string): LibraryDish {
  const dish = libraryDish(key)
  if (!dish) throw notFound('Dish')
  return dish
}

const card = (dataDir: string, dish: LibraryDish, onMenu: ReadonlyMap<string, string>): LibraryCard => ({
  key: dish.key,
  name: dish.name,
  nameAr: dish.nameAr,
  course: dish.course,
  cuisine: dish.cuisine,
  type: factsOf(dish).type,
  pictureKey: libraryPhoto(dataDir, dish)?.key ?? null,
  itemId: onMenu.get(dish.key) ?? null,
})

const detail = (
  dataDir: string,
  dish: LibraryDish,
  onMenu: ReadonlyMap<string, string>,
): LibraryDishDetail => {
  const { tags: _, ...facts } = factsOf(dish)
  return {
    ...card(dataDir, dish, onMenu),
    ...facts,
    description: dish.description,
    descriptionAr: dish.descriptionAr,
    prepArea: dish.prepArea,
    prepMinutes: dish.prepMinutes,
    recipe: dish.recipe.map((l) => ({ ...l })),
  }
}

export async function search(
  ctx: Ctx,
  query: { brandId: string; q: string; course?: string | undefined; limit: number },
) {
  const licences = await licencesOf(ctx)
  const found = searchDishes(query.q, { course: query.course as Course | undefined }).filter((d) =>
    mayOffer(licences, d),
  )
  const onMenu = await libraryItems(ctx, query.brandId)
  return {
    total: found.length,
    dishes: found.slice(0, query.limit).map((d) => card(ctx.services.config.dataDir, d, onMenu)),
  }
}

export async function ownIngredients(ctx: Ctx): Promise<LibraryOwnIngredient[]> {
  return (await ingredientIndex(ctx))
    .filter((i) => i.status === 'active')
    .map(({ id, name, nameAr, baseUnit }) => ({ id, name, nameAr, baseUnit }))
}

const ASK_FIRST = { unsure: 0, new: 1, sure: 2 } as const

export async function plan(ctx: Ctx, brandId: string, keys: readonly string[]): Promise<LibraryPlan> {
  const dishes = [...new Set(keys)].map(dishOf)
  await requireLicence(ctx, dishes)
  const onMenu = await libraryItems(ctx, brandId)
  const canAddRecipes = ctx.can('stock.recipes') && ctx.can('stock.view')
  const own = canAddRecipes ? await ownIngredients(ctx) : []
  const groups = await planGroups(
    ctx,
    dishes.filter((d) => !onMenu.has(d.key)),
  )
  const ingredients = canAddRecipes
    ? ingredientsOf(dishes, groups.fresh).map((key) => {
        const of = ingredientOf(key)
        const found = matchIngredient(of, own)
        return {
          key,
          name: of.name,
          nameAr: of.nameAr,
          baseUnit: of.unit,
          gramsPerPiece: of.gramsPerPiece,
          match: found.kind,
          candidates: found.candidates,
        }
      })
    : []
  return {
    groups: groups.plans,
    dishes: await withTypicalFigures(
      ctx,
      dishes.map((d) => detail(ctx.services.config.dataDir, d, onMenu)),
      own,
    ),
    ingredients: ingredients.sort((a, b) => ASK_FIRST[a.match] - ASK_FIRST[b.match]),
    own,
    canAddRecipes,
    canCreateIngredients: ctx.can('stock.manage'),
  }
}

/** Beside each dish: what it typically costs and sells for at this kind of venue. */
async function withTypicalFigures(
  ctx: Ctx,
  dishes: LibraryDishDetail[],
  own: readonly LibraryOwnIngredient[],
): Promise<LibraryDishDetail[]> {
  const branch = ctx.branchId ? await getBranch(ctx) : (await listBranches(ctx))[0]
  const venue = branch?.venueTypes[0] ?? 'restaurant'
  // Only an ingredient surely the same one lends its cost.
  const mine = new Map(
    [...new Set(dishes.flatMap((d) => d.recipe.map((l) => l.ingredient)))].flatMap((key) => {
      const of = ingredientOf(key)
      const found = matchIngredient(of, [...own])
      const same = found.kind === 'sure' ? found.candidates[0] : undefined
      return same && same.baseUnit === of.unit ? [[key, same.id] as const] : []
    }),
  )
  const costs = await boughtCosts(ctx, [...mine.values()])
  return dishes.map((dish) => {
    const figures = typicalFigures(dishOf(dish.key), venue, (key) => costs.get(mine.get(key) ?? '') ?? null)
    return figures ? { ...dish, typical: figures } : dish
  })
}

export async function prefill(ctx: Ctx, brandId: string, key: string): Promise<LibraryPrefill> {
  const dish = dishOf(key)
  await requireLicence(ctx, [dish])
  const picture = libraryPhoto(ctx.services.config.dataDir, dish)
  return {
    ...detail(ctx.services.config.dataDir, dish, await libraryItems(ctx, brandId)),
    tags: factsOf(dish).tags,
    fileId: picture ? await pictureFile(ctx, picture) : null,
    pictureOrigin: picture?.kind ?? null,
    pictureCredit: picture?.credit ?? null,
  }
}
