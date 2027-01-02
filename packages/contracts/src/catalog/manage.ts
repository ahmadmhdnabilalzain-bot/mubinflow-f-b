import { MENU_SIGNS, PRICE_STYLES } from '@mubinflow/core'
import { z } from 'zod'
import {
  Channel,
  Id,
  IsoDate,
  IsoDateTime,
  inEitherLanguage,
  Name,
  NameInEitherLanguage,
  PositiveFils,
} from '../shared/fields.ts'
import { Allergen, Diet, FoodTag, ItemType, PrepArea, VatCategory } from '../shared/food.ts'
import { WeeklySchedule } from '../shared/schedule.ts'
import { MenuLanguage } from './translations.ts'

/** Shapes for running the menu: what owners create and change. */

/** How an item is priced. weight: the price is per kilogram. open: the cashier types the price. */
export const SoldBy = z.enum(['portion', 'weight', 'open'])
export type SoldBy = z.infer<typeof SoldBy>

/**
 * size: pick exactly one, for example small or large. choice: pick between limits, such as the side dish.
 * extra: optional additions. remove: things to leave out, such as onion.
 */
export const OptionGroupKind = z.enum(['size', 'choice', 'extra', 'remove'])
export type OptionGroupKind = z.infer<typeof OptionGroupKind>

const OptionalName = z.string().trim().max(120).nullish()
const LongText = z.string().trim().max(500).nullish()
const Price = PositiveFils.max(100_000_000)

export const PictureOrigin = z.enum(['own', 'licensed', 'ai'])
export type PictureOrigin = z.infer<typeof PictureOrigin>

export const Picture = z
  .object({ fileId: Id, origin: PictureOrigin, credit: z.string().trim().max(300).nullish() })
  .refine((p) => p.origin !== 'licensed' || Boolean(p.credit), {
    message: 'credit_needed',
    path: ['credit'],
  })
export type Picture = z.infer<typeof Picture>

/**
 * The credit to show with a picture wherever guests see it. Public-domain and CC0 photos ask for nothing; the venue's
 * own and AI pictures have none.
 */
export function creditToShow(origin: string | null, credit: string | null): string | null {
  if (origin !== 'licensed' || !credit || /\b(CC0|Public domain)\b/i.test(credit)) return null
  return credit
}

export const ComboStepInput = inEitherLanguage(
  z
    .object({
      id: Id,
      name: NameInEitherLanguage,
      nameAr: OptionalName,
      min: z.int().min(0).max(20),
      max: z.int().min(1).max(20),
      choices: z.array(z.object({ itemId: Id, surchargeFils: Price })).min(1),
    })
    .refine((s) => s.max >= s.min, { message: 'max_below_min', path: ['max'] }),
)
export type ComboStepInput = z.infer<typeof ComboStepInput>

/** How a dish's calories were worked out. The list is CALORIE_METHODS in uae-rules. */
export const CalorieMethod = z.enum(['sehhi', 'laboratory', 'food_database', 'software', 'other'])
export type CalorieMethod = z.infer<typeof CalorieMethod>

export const NutriMark = z.enum(['a', 'b', 'c', 'd', 'e'])
export type NutriMark = z.infer<typeof NutriMark>
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

/** What menus say beside a dish. Left out when saving, a field stays as it is. */
export const dishFacts = {
  /** The number guests order by. */
  dishNumber: z.int().min(1).max(9999).nullish(),
  serves: z.int().min(1).max(100).nullish(),
  /** Shown as new until this day, and on it. */
  newUntil: Day.nullish(),
  /** The dish cannot be ordered before this time of the day, or before this day. */
  servedFrom: Clock.nullish(),
  availableFrom: Day.nullish(),
  /** Two letters, such as BE. */
  originCountry: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullish(),
  drinkStyle: z.string().trim().max(60).nullish(),
  drinkStyleAr: z.string().trim().max(60).nullish(),
  abvBp: z.int().min(0).max(10_000).nullish(),
  proteinG: z.int().min(0).max(2_000).nullish(),
  /** Served raw or not cooked through: guests are warned. */
  raw: z.boolean().optional(),
  /** No offer and no discount lowers its price. */
  noDiscounts: z.boolean().optional(),
}

/** What a guest is shown of those, and only what was filled in. */
export const ShownDishFacts = z.object({
  dishNumber: z.int().optional(),
  serves: z.int().optional(),
  isNew: z.boolean().optional(),
  servedFrom: z.string().optional(),
  availableFrom: z.string().optional(),
  originCountry: z.string().optional(),
  drinkStyle: z.string().optional(),
  drinkStyleAr: z.string().optional(),
  abvBp: z.int().optional(),
  proteinG: z.int().optional(),
  raw: z.boolean().optional(),
  /** Said on the menu: "discounts not applicable". */
  noDiscounts: z.boolean().optional(),
})
export type ShownDishFacts = z.infer<typeof ShownDishFacts>

export const SectionLayout = z.enum(['list', 'grid', 'framed'])
export type SectionLayout = z.infer<typeof SectionLayout>

/** How a section is set out on the menu. */
export const ShownSectionStyle = z.object({
  note: z.string().optional(),
  noteAr: z.string().optional(),
  layout: SectionLayout.optional(),
  /** Extras told once for the whole section. */
  adds: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), priceFils: z.int() })).optional(),
  pictureFileId: Id.optional(),
  featuredItemId: Id.optional(),
  subgroups: z
    .array(z.object({ name: z.string(), nameAr: z.string().nullish(), itemIds: z.array(Id) }))
    .optional(),
})
export type ShownSectionStyle = z.infer<typeof ShownSectionStyle>

export const Subgroup = z.object({
  name: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().max(60).nullish(),
  itemIds: z.array(Id).max(200),
})
export type Subgroup = z.infer<typeof Subgroup>

const sectionStyle = {
  /** Headings inside the section. */
  subgroups: z.array(Subgroup).max(12).optional(),
  /** A line under the title. */
  note: z.string().trim().max(200).nullish(),
  noteAr: z.string().trim().max(200).nullish(),
  layout: SectionLayout.optional(),
  /** An extra question whose choices are written once for the section, such as "syrup 7". */
  addGroupId: Id.nullish(),
  /** A wide picture of the table, with the names of the dishes on it. */
  pictureFileId: Id.nullish(),
  featuredItemId: Id.nullish(),
}

const itemShape = {
  ...dishFacts,
  brandId: Id,
  name: Name,
  nameAr: OptionalName,
  description: LongText,
  descriptionAr: LongText,
  type: ItemType,
  soldBy: SoldBy,
  /** Per portion, or per kilogram when sold by weight. Includes VAT. */
  priceFils: Price,
  /** How a price by weight is shown and typed. priceFils is per kilogram either way. */
  priceUnit: z.enum(['kg', '100g']).optional(),
  /** Portions that have to be taken together. */
  minQty: z.int().min(1).max(50).optional(),
  perPerson: z.boolean().optional(),
  /** Set for the day; until then the till types it and guests are told to ask. */
  marketPrice: z.boolean().optional(),
  vatCategory: VatCategory,
  prepArea: PrepArea,
  picture: Picture.nullable(),
  allergens: z.array(Allergen),
  /** Someone checked the allergens, alcohol and pork. */
  allergensConfirmed: z.boolean(),
  diets: z.array(Diet),
  tags: z.array(FoodTag).max(40),
  containsAlcohol: z.boolean(),
  containsPork: z.boolean(),
  minAge: z.int().min(1).max(99).nullable(),
  calories: z.int().min(0).max(20_000).nullable(),
  /** How the figure was worked out. */
  calorieMethod: CalorieMethod.nullish(),
  /** The evidence behind the calorie figure: a lab report or the calculation. Left out keeps what was there. */
  calorieEvidenceFileId: Id.nullish(),
  /** On the children's picture menu, cooked first, and counted for the healthy share. Left out keeps what was there. */
  forChildren: z.boolean().optional(),
  /** The health authority's approval of this healthy option. Cleared when the recipe changes. */
  healthyApproval: z.object({ on: IsoDate, reference: z.string().trim().max(60).default('') }).nullish(),
  nutriMark: NutriMark.nullish(),
  /** What comes: the weight of one portion, how many pieces, for how many people. Left out keeps what was there. */
  portionGrams: z.int().min(1).max(100_000).nullish(),
  pieces: z.int().min(1).max(1_000).nullish(),
  /** The venue's own photo with a hand or a fork beside the dish. */
  sizePhotoFileId: Id.nullish(),
  prepMinutes: z.int().min(0).max(600).nullable(),
  barcode: z.string().trim().max(60).nullable(),
  sku: z.string().trim().max(60).nullable(),
  /** Branches where this item is not offered. */
  notInBranches: z.array(Id),
}

export const ItemInput = inEitherLanguage(
  z.object({
    ...itemShape,
    name: NameInEitherLanguage,
    /** Option groups, in the order they are asked. */
    groupIds: z.array(Id).max(20),
    /** Filled for set menus only. */
    comboSteps: z.array(ComboStepInput).max(12),
    /** The version that was opened. Saving fails when someone else has saved since. */
    version: z.int().optional(),
    /** Where to put a new item. Ignored when changing one. */
    sectionId: Id.nullish(),
  }),
)
export type ItemInput = z.infer<typeof ItemInput>

export const ItemDetail = z.object({
  ...itemShape,
  picture: z.object({ fileId: Id, origin: PictureOrigin, credit: z.string().nullable() }).nullable(),
  nameAr: z.string().nullable(),
  description: z.string().nullable(),
  descriptionAr: z.string().nullable(),
  tags: z.array(z.string()),
  id: Id,
  status: z.enum(['active', 'archived']),
  version: z.int(),
  groupIds: z.array(Id),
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
  placements: z.array(
    z.object({
      menuId: Id,
      menuName: z.string(),
      menuNameAr: z.string().nullable(),
      menuStatus: z.enum(['draft', 'live', 'archived']),
      sectionId: Id,
      sectionName: z.string(),
      sectionNameAr: z.string().nullable(),
    }),
  ),
})
export type ItemDetail = z.infer<typeof ItemDetail>

export const ItemRow = z.object({
  ...itemShape,
  nameAr: z.string().nullable(),
  description: z.string().nullable(),
  descriptionAr: z.string().nullable(),
  tags: z.array(z.string()),
  picture: z.object({ fileId: Id, origin: PictureOrigin, credit: z.string().nullable() }).nullable(),
  id: Id,
  status: z.enum(['active', 'archived']),
  sectionNames: z.array(z.string()),
  /** The same places in Arabic, in the same order, with the English where there is no Arabic. */
  sectionNamesAr: z.array(z.string()),
})
export type ItemRow = z.infer<typeof ItemRow>

export const MenuStatus = z.enum(['draft', 'live', 'archived'])

export const MenuInput = inEitherLanguage(
  z.object({
    brandId: Id,
    name: NameInEitherLanguage,
    nameAr: OptionalName,
    /** Empty means every channel. */
    channels: z.array(Channel),
    /** Null means every branch. */
    branchIds: z.array(Id).min(1).nullable(),
    /** Null means always. */
    schedule: WeeklySchedule.nullable(),
  }),
)
export type MenuInput = z.infer<typeof MenuInput>

export const MenuSummary = z.object({
  id: Id,
  brandId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  channels: z.array(Channel),
  branchIds: z.array(Id).nullable(),
  schedule: WeeklySchedule.nullable(),
  status: MenuStatus,
  sectionCount: z.int(),
  itemCount: z.int(),
})
export type MenuSummary = z.infer<typeof MenuSummary>

export const SectionItem = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  type: ItemType,
  soldBy: SoldBy,
  priceFils: z.int(),
  imageFileId: Id.nullable(),
  status: z.enum(['active', 'archived']),
})
export type SectionItem = z.infer<typeof SectionItem>

export const MenuDetail = MenuSummary.extend({
  sections: z.array(
    z.object({
      ...sectionStyle,
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      items: z.array(SectionItem),
    }),
  ),
})
export type MenuDetail = z.infer<typeof MenuDetail>

export const MenuSectionInput = inEitherLanguage(
  z.object({ name: NameInEitherLanguage, nameAr: OptionalName, ...sectionStyle }),
)

export const CheckProblem = z.object({
  /** error: the menu cannot be published. warning: worth fixing. */
  severity: z.enum(['error', 'warning']),
  code: z.string(),
  kind: z.enum(['menu', 'section', 'item', 'group']),
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  /** A date the problem is about, such as when a rule starts. */
  date: z.string().nullable(),
  /** The other dish a hint is about, or the word that looks misspelled. */
  other: z.string().optional(),
})
export type CheckProblem = z.infer<typeof CheckProblem>

const optionShape = {
  id: Id,
  name: NameInEitherLanguage,
  nameAr: OptionalName,
  /** Added to the price of the item. */
  priceFils: Price,
  isDefault: z.boolean(),
  maxQty: z.int().min(1).max(20),
  addsAllergens: z.array(Allergen),
  removesAllergens: z.array(Allergen),
  removesTag: FoodTag.nullable(),
  /** What taking it adds to the dish's figure. A minus figure takes away. */
  calories: z.int().min(-20_000).max(20_000).nullable(),
  /** One more question asked of whoever takes this option, such as the dressing of a salad. */
  followGroupId: Id.nullable().optional(),
}
export const GroupOption = inEitherLanguage(z.object(optionShape))
export type GroupOption = z.infer<typeof GroupOption>

export const GroupInput = inEitherLanguage(
  z
    .object({
      kind: OptionGroupKind,
      name: NameInEitherLanguage,
      nameAr: OptionalName,
      min: z.int().min(0).max(20),
      max: z.int().min(1).max(20),
      /** The allergens of every choice were looked at. A guest's menu may then call a dish free of one. */
      allergensChecked: z.boolean().optional(),
      /** Its choices are written on the menu itself, such as "make it double +25". */
      onMenu: z.boolean().optional(),
      /** Asks how hot, lowest first. A guest's phone remembers the answer. */
      spice: z.boolean().optional(),
      options: z.array(GroupOption).min(1).max(40),
    })
    .refine((g) => g.kind !== 'choice' || g.max >= g.min, { message: 'max_below_min', path: ['max'] }),
)
export type GroupInput = z.infer<typeof GroupInput>

export const OptionGroup = z.object({
  id: Id,
  kind: OptionGroupKind,
  name: z.string(),
  nameAr: z.string().nullable(),
  min: z.int(),
  max: z.int(),
  allergensChecked: z.boolean(),
  onMenu: z.boolean().optional(),
  spice: z.boolean().default(false),
  options: z.array(
    z.object(optionShape).extend({ nameAr: z.string().nullable(), removesTag: z.string().nullable() }),
  ),
  /** How many active items ask this. */
  usedBy: z.int(),
})
export type OptionGroup = z.infer<typeof OptionGroup>

export const PriceRuleKind = z.enum(['fixed', 'percent_off', 'amount_off', 'percent_up'])

const ruleShape = {
  name: Name,
  nameAr: OptionalName,
  itemIds: z.array(Id),
  sectionIds: z.array(Id),
  /** Left out, whatever else the rule covers. */
  excludeItemIds: z.array(Id).max(500).optional(),
  itemTypes: z.array(ItemType),
  branchIds: z.array(Id).min(1).nullable(),
  channels: z.array(Channel),
  /** Floor areas, such as the terrace. Null means everywhere, takeaway included. */
  areaIds: z.array(Id).min(1).nullable().default(null),
  /** Guest groups: only guests whose profile carries one of these. Empty means every guest. */
  guestTags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  schedule: WeeklySchedule.nullable(),
  kind: PriceRuleKind,
  /** fils for fixed and amount_off, basis points for the percentages */
  value: Price,
  /** The highest wins. Rules never add up. */
  priority: z.int().min(0).max(100),
}
export const PriceRuleInput = z
  .object(ruleShape)
  .refine((r) => r.itemIds.length + r.sectionIds.length + r.itemTypes.length > 0, {
    message: 'rule_covers_nothing',
    path: ['itemIds'],
  })
  .refine((r) => !r.kind.startsWith('percent') || r.value <= 10_000, {
    message: 'percent_too_high',
    path: ['value'],
  })
export type PriceRuleInput = z.infer<typeof PriceRuleInput>

export const PriceRuleRow = z.object({
  ...ruleShape,
  nameAr: z.string().nullable(),
  id: Id,
  status: z.enum(['active', 'archived']),
  /** On at this moment, in at least one place. */
  onNow: z.boolean(),
})
export type PriceRuleRow = z.infer<typeof PriceRuleRow>

export const BulkPriceChange = z.object({
  /** Items picked directly, by section or by type. All empty with all=true means every item. */
  all: z.boolean(),
  sectionIds: z.array(Id),
  itemTypes: z.array(ItemType),
  itemIds: z.array(Id),
  /** percent in basis points, amount in fils. Negative lowers the price. */
  kind: z.enum(['percent', 'amount']),
  value: z.int().min(-100_000_000).max(100_000_000),
  /** New prices are rounded to the nearest multiple of this many fils. 1 keeps them exact. */
  roundToFils: z.union([z.literal(1), z.literal(25), z.literal(50), z.literal(100)]),
})
export type BulkPriceChange = z.infer<typeof BulkPriceChange>

export const PriceRow = z.object({
  itemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  oldFils: z.int(),
  newFils: z.int(),
})

/** Where a price that is not the usual one holds, or which surcharge it is. */
export const PriceWhere = z.object({
  /** The name of the offer or special price. */
  offer: z.string().nullable().optional(),
  branchId: Id.nullable().optional(),
  channels: z.array(Channel).optional(),
  areaIds: z.array(Id).nullable().optional(),
  guestTags: z.array(z.string()).optional(),
  /** Runs only at certain times. */
  timed: z.boolean().optional(),
  /** What a choice costs on top of a set menu. The choice is the option named. */
  surcharge: z.boolean().optional(),
})
export type PriceWhere = z.infer<typeof PriceWhere>

export const PriceChangeRow = z.object({
  id: Id,
  itemId: Id,
  itemName: z.string(),
  optionName: z.string().nullable(),
  oldFils: z.int().nullable(),
  newFils: z.int(),
  at: IsoDateTime,
  byName: z.string(),
  source: z.enum(['edit', 'bulk', 'import', 'offer', 'planned']),
  where: PriceWhere.nullable().default(null),
})
export type PriceChangeRow = z.infer<typeof PriceChangeRow>

/** What differs between a menu now and as it was when last published. */
export const MenuChange = z.object({
  kind: z.enum(['added', 'removed', 'price', 'renamed', 'section_added', 'section_removed', 'settings']),
  name: z.string(),
  nameAr: z.string().nullable(),
  /** For "renamed": what it was called. */
  was: z.string().nullable().optional(),
  oldFils: z.int().nullable().optional(),
  newFils: z.int().nullable().optional(),
})
export type MenuChange = z.infer<typeof MenuChange>

export const MenuVersionRow = z.object({ id: Id, at: IsoDateTime, byName: z.string(), itemCount: z.int() })
export type MenuVersionRow = z.infer<typeof MenuVersionRow>

/** One change made to several items. What is left out stays as it is. */
export const ItemChanges = z
  .object({
    priceFils: Price.optional(),
    /** A new price for each dish by its id, when many change by different amounts. */
    prices: z.record(Id, Price).optional(),
    prepArea: PrepArea.optional(),
    vatCategory: VatCategory.optional(),
    status: z.enum(['active', 'archived']).optional(),
    addDiets: z.array(Diet).optional(),
    removeDiets: z.array(Diet).optional(),
  })
  .refine((c) => Object.values(c).some((v) => v !== undefined), { message: 'nothing_to_change' })
export type ItemChanges = z.infer<typeof ItemChanges>

export const ItemsEdit = z.object({
  /** Made by the screen for a change that waits: sent again, it is planned once. */
  requestId: Id.optional(),
  itemIds: z.array(Id).min(1).max(500),
  changes: ItemChanges,
  /** Wait for this day. Without it the change is made now. */
  onDate: z.iso.date().nullable().default(null),
  /** With a day: the time on that day, such as 18:00. Without it the change is made as the day starts. */
  atTime: z.iso.time({ precision: -1 }).nullable().default(null),
  /** The prices the person saw. A change made now is refused when one of them is different by then. */
  expected: z.record(Id, Price).optional(),
})
export type ItemsEdit = z.infer<typeof ItemsEdit>

/** A planned price that a newer one for the same dish and day has taken the place of. */
export const ReplacedPrice = z.object({
  itemName: z.string(),
  itemNameAr: z.string().nullable(),
  priceFils: Price,
  byName: z.string(),
  plannedAt: IsoDateTime,
})
export type ReplacedPrice = z.infer<typeof ReplacedPrice>

export const PlannedChangeRow = z.object({
  id: Id,
  onDate: z.string(),
  atTime: z.string().nullable(),
  changes: ItemChanges,
  items: z.array(z.object({ name: z.string(), nameAr: z.string().nullable() })),
  byName: z.string(),
  status: z.enum(['waiting', 'done', 'cancelled', 'failed']),
  problem: z.string().nullable(),
})
export type PlannedChangeRow = z.infer<typeof PlannedChangeRow>

export const PromotionKind = z.enum(['buy_get', 'package', 'coupon'])
export type PromotionKind = z.infer<typeof PromotionKind>

const Count = z.int().min(1).max(100_000)
const promotionShape = {
  name: Name,
  nameAr: OptionalName,
  kind: PromotionKind,
  /** What has to be on the order, and how many of it. Not used by a coupon. */
  buyItemIds: z.array(Id).max(200),
  buyQty: z.int().min(1).max(100),
  /** What gets cheaper. Empty on a coupon means everything. */
  getItemIds: z.array(Id).max(200),
  getQty: z.int().min(1).max(100),
  /** Basis points off what is got. 10000 is free. */
  percentOff: z.int().min(0).max(10_000),
  /** A coupon may take an amount off instead. */
  amountOff: Price.nullable(),
  code: z.string().trim().min(4).max(20).nullable(),
  maxPerOrder: Count.nullable(),
  maxPerDay: Count.nullable(),
  maxTotal: Count.nullable(),
  /** Another offer may come on top on the same dish. */
  stackable: z.boolean(),
  priority: z.int().min(0).max(100),
  branchIds: z.array(Id).min(1).nullable(),
  channels: z.array(Channel),
  schedule: WeeklySchedule.nullable(),
}
export const PromotionInput = z
  .object(promotionShape)
  .refine((p) => p.kind === 'coupon' || (p.buyItemIds.length > 0 && p.getItemIds.length > 0), {
    message: 'rule_covers_nothing',
    path: ['buyItemIds'],
  })
  .refine((p) => p.kind !== 'coupon' || p.code !== null, { message: 'code_needed', path: ['code'] })
export type PromotionInput = z.infer<typeof PromotionInput>

export const PromotionRow = z.object({
  ...promotionShape,
  nameAr: z.string().nullable(),
  id: Id,
  status: z.enum(['active', 'archived']),
  /** How often it has been given. */
  used: z.int(),
})
export type PromotionRow = z.infer<typeof PromotionRow>

export const AvailabilityState = z.object({
  status: z.enum(['available', 'counting', 'sold_out']),
  remaining: z.int().nullable(),
  until: z.string().nullable(),
  /** Sold out because stock ran out, not because someone switched it off. */
  byStock: z.boolean(),
})
export type AvailabilityState = z.infer<typeof AvailabilityState>

export const AvailabilityBoard = z.object({
  items: z.array(
    z.object({
      itemId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      soldBy: SoldBy,
      sectionName: z.string(),
      sectionNameAr: z.string().nullable(),
      state: AvailabilityState,
    }),
  ),
  options: z.array(
    z.object({
      optionId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      groupName: z.string(),
      groupNameAr: z.string().nullable(),
      state: AvailabilityState,
    }),
  ),
})
export type AvailabilityBoard = z.infer<typeof AvailabilityBoard>

export const SetAvailability = z
  .object({
    itemId: Id.nullish(),
    optionId: Id.nullish(),
    action: z.enum(['sold_out', 'count', 'available']),
    /** How long: until the business day ends, until a time, or until someone switches it back. */
    for: z.enum(['today', 'until', 'manual']).default('today'),
    until: IsoDateTime.nullish(),
    remaining: z.int().min(0).max(9999).nullish(),
  })
  .refine((a) => Boolean(a.itemId) !== Boolean(a.optionId), { message: 'one_target', path: ['itemId'] })
  .refine((a) => a.action !== 'count' || a.remaining != null, {
    message: 'count_needed',
    path: ['remaining'],
  })
  .refine((a) => a.for !== 'until' || a.until != null, { message: 'time_needed', path: ['until'] })
export type SetAvailability = z.infer<typeof SetAvailability>

export const CatalogSettings = z.object({
  /** The menu follows the stock: dishes go when they cannot be made and come back by themselves. */
  autoSoldOut: z.boolean(),
  /** What guests and order screens see of a dish that ran out. */
  show: z.enum(['sold_out', 'hide']).default('sold_out'),
  /** A dish goes when fewer than this many portions are left. */
  reserve: z.int().min(1).max(100).default(1),
  /** Ask a person before taking a dish off. */
  askFirst: z.boolean().default(false),
  /** Also stop a dish when its packaging has run out. */
  packaging: z.boolean().default(false),
})
export type CatalogSettings = z.infer<typeof CatalogSettings>

/** What there is least of, for a dish that stock limits. Quantity in milli base units. */
export const ShortOf = z.object({
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int(),
  baseUnit: z.string(),
})

export const StockFollowRow = z.object({
  itemId: Id.nullable(),
  optionId: Id.nullable(),
  name: z.string(),
  nameAr: z.string().nullable(),
  portions: z.int().nullable(),
  /** Off the menu because of stock. */
  out: z.boolean(),
  /** Would go, and waits for a person to agree. */
  asked: z.boolean(),
  /** A person said it is there although stock says not. */
  kept: z.boolean(),
  countNeeded: z.boolean(),
  never: z.boolean(),
  short: ShortOf.nullable(),
  since: IsoDateTime.nullable(),
})
export type StockFollowRow = z.infer<typeof StockFollowRow>

/** The columns of the menu spreadsheet, in order. Export and import use the same ones. */
export const IMPORT_FIELDS = [
  'section',
  'sectionAr',
  'name',
  'nameAr',
  'description',
  'descriptionAr',
  'price',
  'type',
  'soldBy',
  'prepArea',
  'allergens',
  'allergensConfirmed',
  'diets',
  'tags',
  'containsAlcohol',
  'containsPork',
  'minAge',
  'calories',
  'prepMinutes',
  'barcode',
  'sku',
] as const
export const ImportField = z.enum(IMPORT_FIELDS)
export type ImportField = z.infer<typeof ImportField>

export const ImportRequest = z.object({
  brandId: Id,
  /** New items are placed here, in the section each row names. Null: items are created without a menu. */
  menuId: Id.nullable(),
  /** false only checks the rows. */
  apply: z.boolean(),
  rows: z
    .array(z.partialRecord(ImportField, z.string().max(1000)))
    .min(1)
    .max(2000),
})

export const ImportResult = z.object({
  applied: z.boolean(),
  rows: z.array(
    z.object({
      /** Counting from 1, without the heading row. */
      row: z.int(),
      action: z.enum(['create', 'update', 'skip']),
      name: z.string(),
      /** What the row says the dish costs, as it was read. */
      priceFils: z.int().optional(),
      problems: z.array(z.object({ field: ImportField.nullable(), code: z.string() })),
      /** Kept, but not on the selling menu until somebody has checked it. The problem says why. */
      waiting: z.boolean().optional(),
    }),
  ),
})
export type ImportResult = z.infer<typeof ImportResult>

export const WaitingDish = z.object({
  id: Id,
  menuId: Id,
  menuName: z.string(),
  itemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  section: z.string(),
  sectionAr: z.string().nullable(),
  allergens: z.array(Allergen),
  containsPork: z.boolean(),
  containsAlcohol: z.boolean(),
})
export type WaitingDish = z.infer<typeof WaitingDish>

/** How this branch writes its menu. The signs the law wants show whether they are listed here or not. */
export const MenuStyle = z.object({
  price: z.enum(PRICE_STYLES),
  signs: z
    .array(z.object({ sign: z.enum(MENU_SIGNS), letter: z.string().trim().min(1).max(3) }))
    .max(MENU_SIGNS.length),
  noteEn: z.string().trim().max(300),
  noteAr: z.string().trim().max(300),
  /** The healthy-choice logo the authority gave, printed beside approved dishes. */
  healthyLogoFileId: Id.nullish(),
  /** Refuse to publish a menu below Abu Dhabi's healthy minimums, instead of only warning. */
  holdHealthyRule: z.boolean().optional(),
  /** One sentence set apart at the top of the menu. */
  highlightEn: z.string().trim().max(200).optional(),
  highlightAr: z.string().trim().max(200).optional(),
  /** A further language written beside the names, from the approved translations. */
  thirdLanguage: MenuLanguage.nullish(),
  /** Phones show English and Arabic together, as paper does. */
  bothLanguages: z.boolean().optional(),
})
export type MenuStyle = z.infer<typeof MenuStyle>

/** What the branch charges, for the sentence under the prices. */
export const ShownFees = z.object({
  vatBp: z.int(),
  serviceChargeBp: z.int(),
  municipalityFeeBp: z.int(),
  priceBasis: z.enum(['all_inclusive', 'vat_inclusive', 'exclusive']),
})
export type ShownFees = z.infer<typeof ShownFees>

export const PrintableMenu = z.object({
  fees: ShownFees.optional(),
  /** When the menu is sold, to be said in words. */
  schedule: WeeklySchedule.nullable().optional(),
  /** The day it was made, so that "1 September" needs no year. */
  today: z.string().optional(),
  /** Charged on top at this branch when eating in: 0 when none. */
  serviceChargeBp: z.int(),
  /** Municipality or tourism fee charged when eating in: 0 when none. */
  municipalityFeeBp: z.int(),
  /** Whether that fee is inside the printed prices already, or comes on top. */
  feeInPrices: z.boolean(),
  /** Per guest. Null: there is none. */
  minimumChargeFils: z.int().nullable(),
  style: MenuStyle.optional(),
  name: z.string(),
  nameAr: z.string().nullable(),
  brandName: z.string(),
  brandNameAr: z.string().nullable(),
  logoFileId: Id.nullable(),
  /** The daily energy figures to quote when the menu shows calories. */
  dailyKcal: z.object({ adult: z.int(), child: z.int() }).nullable(),
  sections: z.array(
    z.object({
      ...ShownSectionStyle.shape,
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      third: z.string().optional(),
      /** Dishes with pork are listed apart from the rest. */
      pork: z.boolean(),
      items: z.array(
        z.object({
          ...ShownDishFacts.shape,
          /** Extras written with the dish. */
          extras: z
            .array(z.object({ name: z.string(), nameAr: z.string().nullable(), priceFils: z.int() }))
            .optional(),
          imageFileId: Id.nullable().optional(),
          /** The name in the venue's third language, when one is chosen and approved. */
          third: z.string().optional(),
          id: Id,
          name: z.string(),
          nameAr: z.string().nullable(),
          description: z.string().nullable(),
          descriptionAr: z.string().nullable(),
          soldBy: SoldBy,
          priceFils: z.int(),
          priceUnit: z.enum(['kg', '100g']).optional(),
          marketPrice: z.boolean().optional(),
          minQty: z.int().optional(),
          perPerson: z.boolean().optional(),
          /** Sizes with their full price, when the item has sizes. */
          sizes: z.array(z.object({ name: z.string(), nameAr: z.string().nullable(), priceFils: z.int() })),
          allergens: z.array(Allergen),
          diets: z.array(Diet),
          containsAlcohol: z.boolean(),
          containsPork: z.boolean(),
          calories: z.int().nullable(),
          healthyApproved: z.boolean().optional(),
          nutriMark: NutriMark.nullish(),
        }),
      ),
    }),
  ),
})
export type PrintableMenu = z.infer<typeof PrintableMenu>
