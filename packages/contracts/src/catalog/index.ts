import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Channel, Id, IdParams, IsoDateTime, Ok } from '../shared/fields.ts'
import { Allergen, Diet, FoodTag, ItemType, PrepArea, VatCategory } from '../shared/food.ts'
import {
  AvailabilityBoard,
  BulkPriceChange,
  CatalogSettings,
  CheckProblem,
  GroupInput,
  ImportRequest,
  ImportResult,
  ItemDetail,
  ItemInput,
  ItemRow,
  ItemsEdit,
  MenuChange,
  MenuDetail,
  MenuInput,
  MenuSectionInput,
  MenuSummary,
  MenuVersionRow,
  OptionGroup,
  OptionGroupKind,
  PlannedChangeRow,
  PriceChangeRow,
  PriceRow,
  PriceRuleInput,
  PriceRuleRow,
  PrintableMenu,
  SetAvailability,
  SoldBy,
} from './manage.ts'
import {
  MenuLanguage,
  MenuTextKind,
  TranslationInput,
  TranslationRow,
  TranslationSettings,
} from './translations.ts'

export * from './manage.ts'
export * from './translations.ts'

/** Public contract of the catalog module: endpoints, schemas and types. */

const PlainOption = z.object({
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

const group = <T extends z.ZodType>(option: T) =>
  z.object({
    id: Id,
    kind: OptionGroupKind,
    name: z.string(),
    nameAr: z.string().nullable(),
    min: z.int(),
    max: z.int(),
    options: z.array(option),
  })

/** An option may ask one more question of whoever takes it, and that question asks no further one. */
export const SellableOption = PlainOption.extend({ followUp: group(PlainOption).optional() })
export type SellableOption = z.infer<typeof SellableOption>

export const SellableGroup = group(SellableOption)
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
  /** The timed price that is on, so that staff and guests know until when it lasts. */
  offer: z
    .object({ name: z.string(), nameAr: z.string().nullable(), until: IsoDateTime.nullable() })
    .nullable()
    .optional(),
  vatCategory: VatCategory,
  prepArea: PrepArea,
  imageFileId: Id.nullable(),
  /** Shown with the picture when its licence asks for it. */
  pictureCredit: z.string().nullable(),
  allergens: z.array(Allergen),
  /** Of those, the ones that are there only because the kitchen is using something else today. */
  substituteAllergens: z.array(Allergen).default([]),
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
  /** What the owner wants suggested after this dish. */
  upsellIds: z.array(Id),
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

export const UpsellTarget = z.enum(['item', 'section'])

export const Upsell = z.object({
  targetId: Id,
  targetKind: UpsellTarget,
  targetName: z.string(),
  targetNameAr: z.string().nullable(),
  itemIds: z.array(Id),
})
export type Upsell = z.infer<typeof Upsell>

export const UpsellInput = z.object({
  kind: UpsellTarget,
  /** None takes the rule away. */
  itemIds: z.array(Id).max(6),
})
export type UpsellInput = z.infer<typeof UpsellInput>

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
  /** As marked on the menu, not worked out from a recipe. */
  allergens: z.array(Allergen),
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
  translationSettings: endpoint({
    method: 'GET',
    path: '/catalog/translations/settings',
    summary: 'The menu languages guests may choose, and whether drafts can be made',
    access: 'catalog.manage_menu',
    response: TranslationSettings.extend({ canDraft: z.boolean() }),
  }),
  saveTranslationSettings: endpoint({
    method: 'PUT',
    path: '/catalog/translations/settings',
    summary: 'Choose the menu languages',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: TranslationSettings,
    response: Ok,
  }),
  translations: endpoint({
    method: 'GET',
    path: '/catalog/translations',
    summary: 'Every text of the menu with its translation into one language',
    access: 'catalog.manage_menu',
    query: z.object({ lang: MenuLanguage }),
    response: z.array(TranslationRow),
  }),
  saveTranslations: endpoint({
    method: 'PUT',
    path: '/catalog/translations',
    summary: 'Keep typed or imported translations, to be approved',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: z.object({
      lang: MenuLanguage,
      origin: z.enum(['typed', 'imported']),
      rows: z.array(TranslationInput).max(2_000),
    }),
    response: Ok,
  }),
  draftTranslations: endpoint({
    method: 'POST',
    path: '/catalog/translations/draft',
    summary: 'Have the translating service draft what is missing',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: z.object({ lang: MenuLanguage }),
    response: z.object({ drafted: z.int() }),
  }),
  approveTranslations: endpoint({
    method: 'POST',
    path: '/catalog/translations/approve',
    summary: 'A person approves translations, which guests then see',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: z.object({
      lang: MenuLanguage,
      rows: z
        .array(z.object({ kind: MenuTextKind, id: Id, name: z.string().trim().min(1).max(200) }))
        .max(2_000),
    }),
    response: z.object({ approved: z.int() }),
  }),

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
    query: z.object({
      channel: Channel,
      /** Where the order sits and who it is for, when the prices depend on it. Tags are separated by commas. */
      areaId: Id.optional(),
      guestTags: z.string().max(500).optional(),
    }),
    response: SellableMenu,
  }),
  listMenus: endpoint({
    method: 'GET',
    path: '/catalog/menus',
    summary: 'Every menu with where and when it is used',
    access: 'catalog.view_menu',
    response: z.array(MenuSummary),
  }),
  getMenu: endpoint({
    method: 'GET',
    path: '/catalog/menus/:id',
    summary: 'One menu with its sections and items',
    access: 'catalog.view_menu',
    params: IdParams,
    response: MenuDetail,
  }),
  createMenu: endpoint({
    method: 'POST',
    path: '/catalog/menus',
    summary: 'Start a new menu as a draft',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: MenuInput,
    response: z.object({ id: Id }),
  }),
  updateMenu: endpoint({
    method: 'PUT',
    path: '/catalog/menus/:id',
    summary: 'Change a menu',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: MenuInput,
    response: Ok,
  }),
  copyMenu: endpoint({
    method: 'POST',
    path: '/catalog/menus/:id/copy',
    summary: 'Copy a menu with its sections, as a draft',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    response: z.object({ id: Id }),
  }),
  publishMenu: endpoint({
    method: 'POST',
    path: '/catalog/menus/:id/publish',
    summary: 'Put a menu in front of guests, and keep it as it is now as a version',
    access: 'catalog.manage_menu',
    approval: true,
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  menuChanges: endpoint({
    method: 'GET',
    path: '/catalog/menus/:id/changes',
    summary: 'What differs from the menu as it was last published',
    access: 'catalog.view_menu',
    params: IdParams,
    response: z.object({ since: IsoDateTime.nullable(), changes: z.array(MenuChange) }),
  }),
  menuVersions: endpoint({
    method: 'GET',
    path: '/catalog/menus/:id/versions',
    summary: 'How the menu was each time it was published',
    access: 'catalog.view_menu',
    params: IdParams,
    response: z.array(MenuVersionRow),
  }),
  restoreVersion: endpoint({
    method: 'POST',
    path: '/catalog/menus/:id/versions/:versionId/restore',
    summary: 'Put sections, dishes and prices back as they were in a version',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: z.object({ id: Id, versionId: Id }),
    response: Ok,
  }),
  editItems: endpoint({
    method: 'POST',
    path: '/catalog/items-edit',
    summary: 'Change several items at once, now or on a day to come',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: ItemsEdit,
    response: z.object({ changed: z.int(), planned: z.boolean() }),
  }),
  plannedChanges: endpoint({
    method: 'GET',
    path: '/catalog/planned-changes',
    summary: 'Changes that wait for their day, and what became of the recent ones',
    access: 'catalog.view_menu',
    response: z.array(PlannedChangeRow),
  }),
  cancelPlanned: endpoint({
    method: 'POST',
    path: '/catalog/planned-changes/:id/cancel',
    summary: 'Do not make a planned change after all',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  unpublishMenu: endpoint({
    method: 'POST',
    path: '/catalog/menus/:id/unpublish',
    summary: 'Take a menu back to draft, also restores an archived one',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  archiveMenu: endpoint({
    method: 'POST',
    path: '/catalog/menus/:id/archive',
    summary: 'Put a menu away',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  reorderMenus: endpoint({
    method: 'PUT',
    path: '/catalog/menu-order',
    summary: 'Change the order of menus',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: z.object({ ids: z.array(Id).max(500) }),
    response: Ok,
  }),
  checkMenu: endpoint({
    method: 'GET',
    path: '/catalog/menus/:id/checks',
    summary: 'What is missing before a menu can be published',
    access: 'catalog.view_menu',
    params: IdParams,
    response: z.array(CheckProblem),
  }),
  upsells: endpoint({
    method: 'GET',
    path: '/catalog/upsells',
    summary: 'What is suggested after which dish or category',
    access: 'catalog.view_menu',
    response: z.array(Upsell),
  }),
  saveUpsell: endpoint({
    method: 'PUT',
    path: '/catalog/upsells/:id',
    summary: 'Set what is suggested after a dish or category',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: UpsellInput,
    response: Ok,
  }),
  createSection: endpoint({
    method: 'POST',
    path: '/catalog/menus/:id/sections',
    summary: 'Add a section to a menu',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: MenuSectionInput,
    response: z.object({ id: Id }),
  }),
  updateSection: endpoint({
    method: 'PUT',
    path: '/catalog/sections/:id',
    summary: 'Rename a section',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: MenuSectionInput,
    response: Ok,
  }),
  deleteSection: endpoint({
    method: 'DELETE',
    path: '/catalog/sections/:id',
    summary: 'Remove a section. Its items stay',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  reorderSections: endpoint({
    method: 'PUT',
    path: '/catalog/menus/:id/section-order',
    summary: 'Change the order of sections',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: z.object({ ids: z.array(Id).max(500) }),
    response: Ok,
  }),
  addToSection: endpoint({
    method: 'POST',
    path: '/catalog/sections/:id/items',
    summary: 'Put existing items in a section',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: z.object({ itemIds: z.array(Id).min(1).max(200) }),
    response: Ok,
  }),
  removeFromSection: endpoint({
    method: 'POST',
    path: '/catalog/sections/:id/remove-item',
    summary: 'Take an item out of a section',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: z.object({ itemId: Id }),
    response: Ok,
  }),
  reorderItems: endpoint({
    method: 'PUT',
    path: '/catalog/sections/:id/item-order',
    summary: 'Change the order of items in a section',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: z.object({ ids: z.array(Id).max(500) }),
    response: Ok,
  }),
  listItems: endpoint({
    method: 'GET',
    path: '/catalog/items',
    summary: 'Every item with all its details',
    access: 'catalog.view_menu',
    response: z.array(ItemRow),
  }),
  getItem: endpoint({
    method: 'GET',
    path: '/catalog/items/:id',
    summary: 'One item with everything the editor needs',
    access: 'catalog.view_menu',
    params: IdParams,
    response: ItemDetail,
  }),
  createItem: endpoint({
    method: 'POST',
    path: '/catalog/items',
    summary: 'Add a menu item',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: ItemInput,
    response: z.object({ id: Id }),
  }),
  updateItem: endpoint({
    method: 'PUT',
    path: '/catalog/items/:id',
    summary: 'Change a menu item',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: ItemInput,
    response: Ok,
  }),
  copyItem: endpoint({
    method: 'POST',
    path: '/catalog/items/:id/copy',
    summary: 'Copy a menu item',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    response: z.object({ id: Id }),
  }),
  archiveItem: endpoint({
    method: 'POST',
    path: '/catalog/items/:id/archive',
    summary: 'Stop selling an item',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  restoreItem: endpoint({
    method: 'POST',
    path: '/catalog/items/:id/restore',
    summary: 'Sell an archived item again',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  listGroups: endpoint({
    method: 'GET',
    path: '/catalog/option-groups',
    summary: 'Sizes, choices and extras',
    access: 'catalog.view_menu',
    response: z.array(OptionGroup),
  }),
  saveGroup: endpoint({
    method: 'PUT',
    path: '/catalog/option-groups/:id',
    summary: 'Create or change a group of options',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    body: GroupInput,
    response: Ok,
  }),
  archiveGroup: endpoint({
    method: 'POST',
    path: '/catalog/option-groups/:id/archive',
    summary: 'Remove a group no item uses',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  listPriceRules: endpoint({
    method: 'GET',
    path: '/catalog/price-rules',
    summary: 'Offers and prices that differ by branch, channel or time',
    access: 'catalog.view_menu',
    response: z.array(PriceRuleRow),
  }),
  savePriceRule: endpoint({
    method: 'PUT',
    path: '/catalog/price-rules/:id',
    summary: 'Create or change a price rule',
    access: 'catalog.manage_prices',
    wholeCompany: true,
    params: IdParams,
    body: PriceRuleInput,
    response: Ok,
  }),
  archivePriceRule: endpoint({
    method: 'POST',
    path: '/catalog/price-rules/:id/archive',
    summary: 'End a price rule',
    access: 'catalog.manage_prices',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),
  previewPrices: endpoint({
    method: 'POST',
    path: '/catalog/bulk-prices/preview',
    summary: 'What a price change would do. Changes nothing',
    access: 'catalog.manage_prices',
    wholeCompany: true,
    body: BulkPriceChange,
    response: z.array(PriceRow),
  }),
  applyPrices: endpoint({
    method: 'POST',
    path: '/catalog/bulk-prices/apply',
    summary: 'Change many prices at once, exactly as previewed',
    access: 'catalog.manage_prices',
    wholeCompany: true,
    body: z.object({
      change: BulkPriceChange,
      expected: z.array(z.object({ itemId: Id, oldFils: z.int(), newFils: z.int() })).min(1),
    }),
    response: z.object({ changed: z.int() }),
  }),
  priceHistory: endpoint({
    method: 'GET',
    path: '/catalog/price-history',
    summary: 'Changes of usual prices, newest first',
    access: 'catalog.view_menu',
    query: z.object({ itemId: Id.optional() }),
    response: z.array(PriceChangeRow),
  }),
  availability: endpoint({
    method: 'GET',
    path: '/catalog/availability',
    summary: 'What is sold out or counting down in this branch',
    access: 'catalog.mark_sold_out',
    scope: 'branch',
    response: AvailabilityBoard,
  }),
  setAvailability: endpoint({
    method: 'POST',
    path: '/catalog/availability',
    summary: 'Mark sold out, count down or make available',
    access: 'catalog.mark_sold_out',
    scope: 'branch',
    body: SetAvailability,
    response: Ok,
  }),
  getSettings: endpoint({
    method: 'GET',
    path: '/catalog/settings',
    summary: 'Menu settings of this branch',
    access: 'catalog.mark_sold_out',
    scope: 'branch',
    response: CatalogSettings,
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/catalog/settings',
    summary: 'Change menu settings of this branch',
    access: 'catalog.manage_menu',
    scope: 'branch',
    body: CatalogSettings,
    response: Ok,
  }),
  importItems: endpoint({
    method: 'POST',
    path: '/catalog/import',
    summary: 'Check or take in items from a spreadsheet',
    access: 'catalog.manage_menu',
    wholeCompany: true,
    body: ImportRequest,
    response: ImportResult,
  }),
  printableMenu: endpoint({
    method: 'GET',
    path: '/catalog/menus/:id/print',
    summary: 'A menu of this branch with its prices, for paper',
    access: 'catalog.view_menu',
    scope: 'branch',
    params: IdParams,
    response: PrintableMenu,
  }),
}
