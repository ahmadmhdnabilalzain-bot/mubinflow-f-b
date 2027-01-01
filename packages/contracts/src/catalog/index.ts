import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Channel, Id } from '../shared/fields.ts'
import { Allergen, Diet, FoodTag, ItemType, PrepArea, VatCategory } from '../shared/food.ts'

/** Public contract of the catalog module: endpoints, schemas and types. */

/** How an item is priced. weight: the price is per kilogram. open: the cashier types the price. */
export const SoldBy = z.enum(['portion', 'weight', 'open'])

/**
 * size: pick exactly one, for example small or large. choice: pick between limits, such as the side dish.
 * extra: optional additions. remove: things to leave out, such as onion.
 */
export const OptionGroupKind = z.enum(['size', 'choice', 'extra', 'remove'])

export const SellableOption = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  priceFils: z.int(),
  isDefault: z.boolean(),
  maxQty: z.int(),
  soldOut: z.boolean(),
  addsAllergens: z.array(Allergen),
  removesAllergens: z.array(Allergen),
  /** What it leaves out, for example "onion". */
  removesTag: FoodTag.nullable(),
})
export type SellableOption = z.infer<typeof SellableOption>

export const SellableGroup = z.object({
  id: Id,
  kind: OptionGroupKind,
  name: z.string(),
  nameAr: z.string().nullable(),
  min: z.int(),
  max: z.int(),
  options: z.array(SellableOption),
})
export type SellableGroup = z.infer<typeof SellableGroup>

export const SellableItem = z.object({
  id: Id,
  brandId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  description: z.string().nullable(),
  descriptionAr: z.string().nullable(),
  type: ItemType,
  soldBy: SoldBy,
  /** What it costs now on this channel, after timed prices. Per kilogram when sold by weight. */
  priceFils: z.int(),
  /** The usual price, when a timed price is lower. */
  usualPriceFils: z.int().nullable(),
  vatCategory: VatCategory,
  prepArea: PrepArea,
  imageFileId: Id.nullable(),
  allergens: z.array(Allergen),
  diets: z.array(Diet),
  tags: z.array(FoodTag),
  containsAlcohol: z.boolean(),
  containsPork: z.boolean(),
  minAge: z.int().nullable(),
  calories: z.int().nullable(),
  prepMinutes: z.int().nullable(),
  barcode: z.string().nullable(),
  soldOut: z.boolean(),
  /** Portions left, when the kitchen counts down. */
  remaining: z.int().nullable(),
  groups: z.array(SellableGroup),
  /** For set menus: each step and what can be chosen in it. */
  comboSteps: z.array(
    z.object({
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      min: z.int(),
      max: z.int(),
      choices: z.array(z.object({ itemId: Id, surchargeFils: z.int() })),
    }),
  ),
})
export type SellableItem = z.infer<typeof SellableItem>

export const SellableMenu = z.object({
  menus: z.array(
    z.object({
      id: Id,
      brandId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      sections: z.array(
        z.object({
          id: Id,
          name: z.string(),
          nameAr: z.string().nullable(),
          itemIds: z.array(Id),
        }),
      ),
    }),
  ),
  /** Every item above once, plus items that only appear inside set menus. */
  items: z.array(SellableItem),
})
export type SellableMenu = z.infer<typeof SellableMenu>

/** A short list of everything on the menus, for pages of other modules that link to menu items. */
export const IndexedItem = z.object({
  id: Id,
  brandId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  type: ItemType,
  soldBy: SellableItem.shape.soldBy,
  /** The usual price, without timed offers. */
  priceFils: z.int(),
  status: z.enum(['active', 'archived']),
  sectionNames: z.array(z.string()),
  options: z.array(
    z.object({
      id: Id,
      groupName: z.string(),
      name: z.string(),
      nameAr: z.string().nullable(),
      priceFils: z.int(),
    }),
  ),
})
export type IndexedItem = z.infer<typeof IndexedItem>

export const catalogApi = {
  itemIndex: endpoint({
    method: 'GET',
    path: '/catalog/item-index',
    summary: 'Every menu item with its options, for recipes, offers and reports',
    access: 'session',
    response: z.array(IndexedItem),
  }),
  sellableMenu: endpoint({
    method: 'GET',
    path: '/catalog/sellable-menu',
    summary: 'What this branch sells right now on one channel, with current prices',
    access: 'session',
    scope: 'branch',
    query: z.object({ channel: Channel }),
    response: SellableMenu,
  }),
}
