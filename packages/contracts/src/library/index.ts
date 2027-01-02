import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, PositiveFils } from '../shared/fields.ts'
import { Allergen, Diet, ItemType, PrepArea } from '../shared/food.ts'

/** Public contract of the Dish Library: finding well-known dishes and copying them into a menu. */

const BaseUnit = z.enum(['g', 'ml', 'pc'])

export const LibraryCard = z.object({
  key: z.string(),
  name: z.string(),
  nameAr: z.string(),
  course: z.string(),
  cuisine: z.string(),
  type: ItemType,
  /** The photo to show, served at /api/library/pictures/<key>. Null: there is none, and the name is shown alone. */
  pictureKey: z.string().nullable(),
  /** The item made from it, when the brand has it already. */
  itemId: Id.nullable(),
})
export type LibraryCard = z.infer<typeof LibraryCard>

export const LibraryDishDetail = LibraryCard.extend({
  /** Estimates of ours for this kind of venue, until the venue's own bills replace the costs. */
  typical: z.object({ costFils: z.int(), priceFils: z.int(), ownCosts: z.boolean() }).optional(),
  description: z.string(),
  descriptionAr: z.string(),
  prepArea: PrepArea,
  prepMinutes: z.int(),
  allergens: z.array(Allergen),
  diets: z.array(Diet),
  containsPork: z.boolean(),
  containsAlcohol: z.boolean(),
  calories: z.int(),
  recipe: z.array(z.object({ ingredient: z.string(), qty: z.number() })),
})
export type LibraryDishDetail = z.infer<typeof LibraryDishDetail>

export const LibraryOwnIngredient = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  baseUnit: BaseUnit,
})
export type LibraryOwnIngredient = z.infer<typeof LibraryOwnIngredient>

/** One ingredient the chosen recipes call for, and what the venue has that could be it. */
export const LibraryIngredientPlan = z.object({
  key: z.string(),
  name: z.string(),
  nameAr: z.string(),
  baseUnit: BaseUnit,
  gramsPerPiece: z.number().nullable(),
  match: z.enum(['sure', 'unsure', 'new']),
  candidates: z.array(LibraryOwnIngredient),
})
export type LibraryIngredientPlan = z.infer<typeof LibraryIngredientPlan>

/** Sizes, choices, extras or things to leave out that the chosen dishes usually have. */
export const LibraryGroupPlan = z.object({
  key: z.string(),
  kind: z.enum(['size', 'choice', 'extra', 'remove']),
  name: z.string(),
  nameAr: z.string(),
  /** Which of the chosen dishes ask it. */
  dishKeys: z.array(z.string()),
  /** The venue has it already, so its own prices apply and nothing is asked. */
  existing: z.boolean(),
  options: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      nameAr: z.string(),
      /** Suggested addition to the price, or the venue's own when it has the group. */
      priceFils: z.int(),
    }),
  ),
})
export type LibraryGroupPlan = z.infer<typeof LibraryGroupPlan>

export const LibraryPlan = z.object({
  groups: z.array(LibraryGroupPlan),
  dishes: z.array(LibraryDishDetail),
  /** Every ingredient the recipes use, the ones to ask about first. Empty when the person may not see stock. */
  ingredients: z.array(LibraryIngredientPlan),
  /** The venue's whole store room, for choosing by hand. */
  own: z.array(LibraryOwnIngredient),
  canAddRecipes: z.boolean(),
  canCreateIngredients: z.boolean(),
})
export type LibraryPlan = z.infer<typeof LibraryPlan>

const Keys = z.array(z.string().max(80)).min(1).max(100)

export const LibraryChoice = z.object({
  /** The library ingredient. */
  key: z.string().max(80),
  /** create: a new ingredient. leave: keep it out of the recipes. Otherwise the venue's own ingredient. */
  use: z.union([Id, z.enum(['create', 'leave'])]),
  /** Asked when the venue counts in pieces and the recipe in grams, or the other way round. */
  gramsPerPiece: z.number().positive().max(100_000).nullish(),
})
export type LibraryChoice = z.infer<typeof LibraryChoice>

export const LibraryAddition = z.object({
  brandId: Id,
  /** Null: the items are made but put on no menu. */
  menuId: Id.nullable(),
  /** Null with a menu: each dish goes into a section named after its course. */
  sectionId: Id.nullable(),
  /** The person looked at the allergens and calories of every dish below and agrees. Needed on a published menu. */
  confirmed: z.boolean(),
  dishes: z
    .array(
      z.object({
        key: z.string().max(80),
        priceFils: PositiveFils.max(100_000_000),
        /** What the person corrected. Left out: as the library has it. */
        allergens: z.array(Allergen).optional(),
        calories: z.int().min(0).max(20_000).optional(),
      }),
    )
    .min(1)
    .max(100),
  recipes: z.boolean(),
  ingredients: z.array(LibraryChoice).max(400),
  /** Give the dishes their usual sizes, extras and things to leave out. */
  options: z.boolean().default(true),
  /** What the person changed. A group not named here is taken as suggested. */
  groups: z
    .array(
      z.object({
        key: z.string().max(120),
        include: z.boolean(),
        prices: z.record(z.string(), PositiveFils.max(10_000_000)).default({}),
      }),
    )
    .max(100)
    .default([]),
})
export type LibraryAddition = z.infer<typeof LibraryAddition>

export const LibraryAdded = z.object({
  added: z.array(z.object({ key: z.string(), itemId: Id })),
  /** Dishes the brand already had, so nothing was added for them. */
  skipped: z.array(z.string()),
  ingredientsCreated: z.int(),
  recipes: z.int(),
  /** Recipes that lack an ingredient, because it was left out or could not be converted. */
  incompleteRecipes: z.array(z.string()),
})
export type LibraryAdded = z.infer<typeof LibraryAdded>

/** What the item editor fills in when a dish is picked there. */
export const LibraryPrefill = LibraryDishDetail.extend({
  tags: z.array(z.string()),
  fileId: Id.nullable(),
  pictureOrigin: z.enum(['own', 'licensed', 'ai']).nullable(),
  pictureCredit: z.string().nullable(),
})
export type LibraryPrefill = z.infer<typeof LibraryPrefill>

const photoCount = 100

export const WritingStyle = z.enum(['cafeteria', 'casual', 'cafe', 'emirati', 'fine', 'bar', 'bakery'])
export type WritingStyle = z.infer<typeof WritingStyle>

export const DishDescription = z.object({
  status: z.enum(['waiting', 'working', 'done', 'failed']),
  problem: z.string().nullable(),
  style: WritingStyle,
  /** The proposal, for a person to accept into the item. */
  description: z.string().nullable(),
  descriptionAr: z.string().nullable(),
})
export type DishDescription = z.infer<typeof DishDescription>

export const libraryApi = {
  askDescription: endpoint({
    method: 'POST',
    path: '/library/describe',
    summary: 'Ask for a proposed description of a dish, made from its recipe only',
    access: 'catalog.manage_menu',
    scope: 'branch',
    only: 'cloud',
    body: z.object({ itemId: Id, style: WritingStyle.optional() }),
    response: z.object({ id: Id }),
  }),
  description: endpoint({
    method: 'GET',
    path: '/library/describe/:id',
    summary: 'How far a proposed description is',
    access: 'catalog.manage_menu',
    scope: 'branch',
    params: IdParams,
    response: DishDescription,
  }),
  preparePhoto: endpoint({
    method: 'POST',
    path: '/library/photos/prepare',
    summary: 'A square, slightly brighter copy of a photo, cropped to the plate',
    access: 'catalog.manage_menu',
    body: z.object({ fileId: Id }),
    response: z.object({ fileId: Id }),
  }),
  matchPhotos: endpoint({
    method: 'POST',
    path: '/library/photos/match',
    summary: 'Which item each photo is of, going by its file name',
    access: 'catalog.manage_menu',
    body: z.object({ brandId: Id, names: z.array(z.string().max(200)).min(1).max(photoCount) }),
    response: z.array(z.object({ name: z.string(), itemId: Id.nullable() })),
  }),
  applyPhotos: endpoint({
    method: 'POST',
    path: '/library/photos/apply',
    summary: 'Give several items their photo at once',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: z.object({
      photos: z
        .array(z.object({ itemId: Id, fileId: Id }))
        .min(1)
        .max(photoCount),
    }),
    response: z.object({ applied: z.int() }),
  }),
  search: endpoint({
    method: 'GET',
    path: '/library/dishes',
    summary: 'Well-known dishes that fit what was typed, in either language',
    access: 'catalog.view_menu',
    query: z.object({
      brandId: Id,
      q: z.string().max(80).default(''),
      course: z.string().max(40).optional(),
      limit: z.coerce.number().int().min(1).max(600).default(60),
    }),
    response: z.object({ total: z.int(), dishes: z.array(LibraryCard) }),
  }),
  plan: endpoint({
    method: 'POST',
    path: '/library/plan',
    summary: 'What the chosen dishes contain and which of the venue’s ingredients their recipes would use',
    access: 'catalog.manage_menu',
    body: z.object({ brandId: Id, keys: Keys }),
    response: LibraryPlan,
  }),
  add: endpoint({
    method: 'POST',
    path: '/library/add',
    summary: 'Copy the chosen dishes into the menu, with prices and recipes',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: LibraryAddition,
    response: LibraryAdded,
  }),
  prefill: endpoint({
    method: 'POST',
    path: '/library/prefill',
    summary: 'One dish with its picture, ready for the item editor',
    access: 'catalog.manage_menu',
    body: z.object({ brandId: Id, key: z.string().max(80) }),
    response: LibraryPrefill,
  }),
}
