import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import {
  Channel,
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  Name,
  Ok,
  OptionalText,
  QtyMilli,
} from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'
import { Sending } from '../shared/sending.ts'

/** Public contract of the stock module: endpoints, schemas and types. */

export const BaseUnitCode = z.enum(['g', 'ml', 'pc'])
export const INGREDIENT_CATEGORIES = [
  'meat',
  'poultry',
  'seafood',
  'dairy',
  'vegetables',
  'fruit',
  'dry',
  'bakery',
  'drinks',
  'alcohol',
  'shisha',
  'packaging',
  'cleaning',
  'smallware',
  'uniform',
  'other',
] as const
export const IngredientCategory = z.enum(INGREDIENT_CATEGORIES)
export const Storage = z.enum(['ambient', 'chilled', 'frozen'])
/** Single-use things the plastics bans name. The rules themselves live in uae-rules. */
export const PLASTIC_ITEMS = [
  'bag',
  'cup',
  'lid',
  'cutlery',
  'plate',
  'straw',
  'stirrer',
  'foam_box',
  'container',
  'table_cover',
  'cotton_bud',
  'chopsticks',
  'paper_bag',
] as const
export const PlasticItem = z.enum(PLASTIC_ITEMS)

const Qty = QtyMilli.min(0).max(1_000_000_000_000)
const PositiveQty = Qty.min(1)
/** Share in basis points. 10000 = nothing is lost. */
const UsableBp = z.int().min(100).max(10_000)

/** A way of buying it, such as "Carton of 12 x 1 L". qty is what one holds, in milli base units. */
export const Pack = z.object({ id: Id, name: z.string(), qty: z.int() })
export type Pack = z.infer<typeof Pack>

export const IngredientInput = z.object({
  name: Name,
  nameAr: OptionalText,
  category: IngredientCategory,
  baseUnit: BaseUnitCode,
  /** prepared: made in the kitchen from its own recipe. */
  kind: z.enum(['bought', 'prepared']).default('bought'),
  /** For prepared items: true when batches are recorded and sales take from them. */
  stocked: z.boolean().default(false),
  usableBp: UsableBp.default(10_000),
  allergens: z.array(Allergen).default([]),
  /** Milligrams per millilitre, when it is bought by weight and used by volume or the other way round. */
  densityMgPerMl: z.int().min(1).max(30_000).nullish(),
  storage: Storage.default('ambient'),
  shelfLifeDays: z.int().min(1).max(3650).nullish(),
  /** For bars: what one bottle holds, so open bottles can be counted in tenths. */
  bottleQty: PositiveQty.nullish(),
  /** In grams, to work out what is left in an open bottle from what it weighs. Both or neither. */
  bottleFullG: z.int().min(1).max(50_000).nullish(),
  bottleTareG: z.int().min(1).max(50_000).nullish(),
  plasticItem: PlasticItem.nullish(),
  /** Made in the UAE from recycled material, which the plastics rules allow. */
  recycled: z.boolean().default(false),
  /** Bags: how thick, in microns. Thin bags are banned, paper ones too. */
  thicknessMicrons: z.int().min(1).max(5000).nullish(),
  status: z.enum(['active', 'archived']).default('active'),
  /** Kept in a store room of its own. */
  containsPork: z.boolean().default(false),
  packs: z
    .array(z.object({ id: Id.optional(), name: Name, qty: PositiveQty }))
    .max(12)
    .default([]),
})
export type IngredientInput = z.input<typeof IngredientInput>

export const Ingredient = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  category: IngredientCategory,
  baseUnit: BaseUnitCode,
  kind: z.enum(['bought', 'prepared']),
  stocked: z.boolean(),
  usableBp: z.int(),
  allergens: z.array(Allergen),
  densityMgPerMl: z.int().nullable(),
  storage: Storage,
  shelfLifeDays: z.int().nullable(),
  bottleQty: z.int().nullable(),
  bottleFullG: z.int().nullable(),
  bottleTareG: z.int().nullable(),
  plasticItem: PlasticItem.nullable(),
  recycled: z.boolean(),
  thicknessMicrons: z.int().nullable(),
  status: z.enum(['active', 'archived']),
  containsPork: z.boolean(),
  packs: z.array(Pack),
})
export type Ingredient = z.infer<typeof Ingredient>

export const StockRow = Ingredient.extend({
  onHandQty: z.int(),
  /** The part of it that food safety blocked. It is on the shelf and must not be used. */
  blockedQty: z.int(),
  reorderQty: z.int().nullable(),
  /** Where it is normally kept and used from in this branch. */
  placeId: Id.nullable(),
  leadDays: z.int(),
  /** Below zero although something was once delivered or counted: a count or a delivery is missing. */
  toFix: z.boolean(),
  low: z.boolean(),
  nextExpiry: IsoDate.nullable(),
  /** Micro-AED per base unit. Null when unknown or when the person may not see costs. */
  unitCostMicro: z.int().nullable(),
  valueFils: z.int().nullable(),
})
export type StockRow = z.infer<typeof StockRow>

export const MovementKind = z.enum([
  'opening',
  'receipt',
  'return',
  'sale',
  'sale_reversed',
  'count',
  'waste',
  'staff_meal',
  'production_in',
  'production_out',
  'transfer_in',
  'transfer_out',
  'join',
  'move',
])
export type MovementKind = z.infer<typeof MovementKind>

export const DishRef = z.object({ menuItemId: Id, name: z.string(), nameAr: z.string().nullable() })

/** Money per base unit is in micro-AED. Empty usual: the ingredient was never billed before. */
export const PriceCheck = z.object({
  unitCostMicro: z.int(),
  usualUnitCostMicro: z.int().nullable(),
  riseBp: z.int().nullable(),
  dearer: z.boolean(),
  /** Dishes that cost more than the target share of their price if this price stays. */
  dishes: z.array(
    z.object({
      menuItemId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      costBp: z.int(),
      wasCostBp: z.int(),
    }),
  ),
})
export type PriceCheck = z.infer<typeof PriceCheck>

/** Dishes that a supplier's new price pushed past the cost target, and the price that repairs each. */
export const PriceShock = z.object({
  targetCostBp: z.int(),
  ingredients: z.array(
    z.object({
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: BaseUnitCode,
      riseBp: z.int(),
      usualUnitCostMicro: z.int(),
      unitCostMicro: z.int(),
      date: IsoDate,
      supplierName: z.string().nullable(),
    }),
  ),
  dishes: z.array(
    z.object({
      menuItemId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      soldBy: z.string(),
      priceFils: z.int(),
      /** One portion, or one kilogram when sold by weight, at the usual prices and at the new ones. */
      costBeforeFils: z.int(),
      costFils: z.int(),
      costBeforeBp: z.int(),
      costBp: z.int(),
      /** The menu price with VAT at which the cost is the target share again. */
      repairFils: z.int(),
      /** It now costs as much as it brings in without VAT, or more. */
      loses: z.boolean(),
      ingredientIds: z.array(Id),
    }),
  ),
})
export type PriceShock = z.infer<typeof PriceShock>

/** What would do instead of something that cannot be had. */
export const Alternatives = z.object({
  ingredient: z.object({ id: Id, name: z.string(), nameAr: z.string().nullable(), baseUnit: BaseUnitCode }),
  /** How many dishes use it. */
  dishes: z.int(),
  alternatives: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      /** Those marked on the ingredient. */
      allergens: z.array(Allergen),
      /** Usable in this branch. */
      onHandQty: z.int(),
      unitCostMicro: z.int().nullable(),
      /** Against what is missing, ratio included. 1000 is ten percent dearer. Null when a price is unknown. */
      costChangeBp: z.int().nullable(),
      /** The swap the kitchen agreed, if there is one. */
      ruleId: Id.nullable(),
      ratioBp: z.int(),
      dishes: z.array(
        z.object({
          menuItemId: Id,
          name: z.string(),
          nameAr: z.string().nullable(),
          adds: z.array(Allergen),
          costFils: z.int().nullable(),
          costWithFils: z.int().nullable(),
        }),
      ),
    }),
  ),
})
export type Alternatives = z.infer<typeof Alternatives>

export const SubstituteInput = z.object({
  ingredientId: Id,
  substituteId: Id,
  /** 10000 = the same quantity. */
  ratioBp: z.int().min(1).max(100_000).default(10_000),
  /** Menu items, options or prepared items it may be used in. Empty: every recipe. */
  targets: z.array(Id).max(200).default([]),
  note: OptionalText,
  archived: z.boolean().default(false),
})
export type SubstituteInput = z.input<typeof SubstituteInput>
const SubstituteSide = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  allergens: z.array(Allergen),
})
export const Substitute = z.object({
  id: Id,
  ingredient: SubstituteSide,
  substitute: SubstituteSide,
  ratioBp: z.int(),
  targets: z.array(Id),
  note: z.string().nullable(),
  /** In use in this branch since. */
  activeSince: IsoDateTime.nullable(),
  startedBy: z.string().nullable(),
  /** The dishes it changes, and the allergens it adds to what their menu says. */
  dishes: z.array(
    z.object({ menuItemId: Id, name: z.string(), nameAr: z.string().nullable(), adds: z.array(Allergen) }),
  ),
})
export type Substitute = z.infer<typeof Substitute>

export const IngredientDetail = z.object({
  ingredient: StockRow,
  places: z.array(z.object({ placeId: Id, qty: z.int() })),
  batches: z.array(
    z.object({
      id: Id,
      code: z.string().nullable(),
      expiresOn: IsoDate.nullable(),
      qty: z.int(),
      blocked: z.boolean(),
    }),
  ),
  movements: z.array(
    z.object({
      id: Id,
      at: IsoDateTime,
      kind: MovementKind,
      qty: z.int(),
      placeId: Id,
      note: z.string().nullable(),
    }),
  ),
  prices: z.array(
    z.object({
      id: Id,
      date: IsoDate,
      unitCostMicro: z.int(),
      supplierName: z.string().nullable(),
      source: z.enum(['bill', 'opening']),
    }),
  ),
  /** Dishes this goes into, through prepared items too. */
  usedIn: z.array(DishRef),
  /** Average use per day over the last four weeks, and the level that covers the delivery time. */
  dailyUseQty: z.int(),
  suggestedReorderQty: z.int(),
})
export type IngredientDetail = z.infer<typeof IngredientDetail>

/** What a store room is set aside for. */
export const Keeps = z.enum(['any', 'pork', 'alcohol'])
export const Place = z.object({ id: Id, name: z.string(), nameAr: z.string().nullable(), keeps: Keeps })
export type Place = z.infer<typeof Place>
/** Left out, what the room is for stays as it was. */
export const PlaceInput = z.object({ name: Name, nameAr: OptionalText, keeps: Keeps.optional() })

export const ColdUnit = z.object({
  equipmentId: Id,
  name: z.string(),
  kind: z.enum(['fridge', 'freezer']),
  tempTenthC: z.int(),
  limitTenthC: z.int().nullable(),
  /** The first of the bad readings in a row. */
  warmSince: IsoDateTime,
  lastGoodAt: IsoDateTime.nullable(),
  /** When chilled food is to be thrown away. Null where the law gives no time, as for a freezer. */
  throwOutAt: IsoDateTime.nullable(),
  /** The stock place this unit is, when somebody said so. Else the items are all that is stored this way. */
  placeId: Id.nullable(),
  /** Most worth saving first. Money only for those who see costs. */
  items: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: z.enum(['g', 'ml', 'pc']),
      qty: z.int(),
      valueFils: z.int().nullable(),
      expiresOn: IsoDate.nullable(),
      expired: z.boolean(),
    }),
  ),
  valueFils: z.int().nullable(),
  readings: z.array(
    z.object({
      at: IsoDateTime,
      tempTenthC: z.int(),
      ok: z.boolean(),
      byName: z.string(),
      correctiveAction: z.string().nullable(),
    }),
  ),
})
export type ColdUnit = z.infer<typeof ColdUnit>
export const ColdReport = z.object({ units: z.array(ColdUnit), places: z.array(Place) })
export type ColdReport = z.infer<typeof ColdReport>

export const LevelInput = z.object({
  reorderQty: Qty.nullable(),
  placeId: Id.nullish(),
  leadDays: z.int().min(0).max(60).default(2),
})

/** One row of the Excel import. Quantities are in the unit named. */
export const StockImportRow = z.object({
  name: Name,
  nameAr: OptionalText,
  category: IngredientCategory.default('other'),
  unit: z.enum(['g', 'kg', 'ml', 'l', 'pc', 'dozen']),
  usablePercent: z.number().min(1).max(100).nullish(),
  reorderLevel: z.number().min(0).nullish(),
  openingQty: z.number().min(0).nullish(),
  /** AED for one unit, for example per kg. */
  openingPrice: z.number().min(0).nullish(),
})
export type StockImportRow = z.input<typeof StockImportRow>

export const RecipeKind = z.enum(['item', 'option', 'prep'])
export type RecipeKind = z.infer<typeof RecipeKind>
export const RecipeLine = z.object({
  ingredientId: Id,
  /** Usable quantity that ends up in the dish, in milli base units. With mode remove, 0 takes all of it out. */
  qty: Qty,
  mode: z.enum(['add', 'remove']).default('add'),
  /** Empty means every channel. Packaging is usually takeaway and delivery only. */
  channels: z.array(Channel).default([]),
})
export type RecipeLine = z.infer<typeof RecipeLine>
export const RecipeInput = z.object({
  /** What it makes: 1000 for one portion, 1000000 for one kg of a dish sold by weight, or the batch size. */
  outputQty: PositiveQty,
  /** For size options: how much of the dish's recipe is used. 15000 = one and a half. */
  scaleBp: z.int().min(0).max(100_000).default(10_000),
  method: z.string().trim().max(5000).nullish(),
  lines: z.array(RecipeLine).max(80),
  /** The day this version starts to apply. Left out: today. */
  effectiveFrom: IsoDate.nullish(),
})
export type RecipeInput = z.input<typeof RecipeInput>

const CostShare = z.object({
  ingredientId: Id,
  qty: z.int(),
  /** What leaves the store room after trimming and cooking losses. */
  grossQty: z.int(),
  costMicro: z.int().nullable(),
})
export const RecipeVersion = z.object({
  version: z.int(),
  effectiveFrom: IsoDate.nullable(),
  savedAt: IsoDateTime,
  status: z.enum(['current', 'scheduled', 'old']),
  outputQty: z.int(),
  scaleBp: z.int(),
  method: z.string().nullable(),
  lines: z.array(RecipeLine),
})
export type RecipeVersion = z.infer<typeof RecipeVersion>

export const RecipeDetail = z.object({
  /** The latest versions, newest first. The one shown above them is the current one. */
  versions: z.array(RecipeVersion),
  version: z.int(),
  outputQty: z.int(),
  scaleBp: z.int(),
  method: z.string().nullable(),
  lines: z.array(RecipeLine),
  shares: z.array(CostShare),
  costFils: z.int().nullable(),
  incomplete: z.boolean(),
  allergens: z.array(Allergen),
})
export type RecipeDetail = z.infer<typeof RecipeDetail>

export const DishCost = z.object({
  menuItemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  section: z.string(),
  soldBy: z.enum(['portion', 'weight', 'open']),
  /** Menu price with VAT, per portion or per kg. */
  priceFils: z.int(),
  netPriceFils: z.int(),
  hasRecipe: z.boolean(),
  /** In the recipe, but the menu does not warn guests about it. */
  unmarkedAllergens: z.array(Allergen),
  costFils: z.int(),
  incomplete: z.boolean(),
  /** Partly from example prices: nothing of it has been bought yet. */
  example: z.boolean().optional(),
  costBp: z.int().nullable(),
  marginFils: z.int().nullable(),
  /** Menu price with VAT that would reach the target cost percent. */
  suggestedPriceFils: z.int().nullable(),
  options: z.array(
    z.object({
      id: Id,
      groupName: z.string(),
      name: z.string(),
      nameAr: z.string().nullable(),
      hasRecipe: z.boolean(),
    }),
  ),
})
export type DishCost = z.infer<typeof DishCost>

export const CostingMethodInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('last_bill') }),
  z.object({
    kind: z.literal('average_of_last'),
    bills: z.int().min(2).max(12).default(3),
    weighting: z.enum(['weighted', 'simple']).default('weighted'),
  }),
  z.object({ kind: z.literal('weighted_average') }),
])
export type CostingMethodInput = z.infer<typeof CostingMethodInput>
export const CostingSettings = z.object({
  method: CostingMethodInput,
  /** The cost percent dishes should reach, used to suggest prices. */
  targetCostBp: z.int().min(500).max(9_000),
  /** Tell me when a supplier bill raises a dish's cost by more than this. */
  alertRiseBp: z.int().min(100).max(10_000),
  /** Warn when a bill is dearer than the last three of the same ingredient by more than this. */
  billRiseBp: z.int().min(100).max(10_000).default(1_000),
  /**
   * Whether waste, staff meals, preparation and transfers may take more than the books say is there. Sales always may:
   * the food is already served.
   */
  belowZero: z.enum(['allow', 'refuse']).default('allow'),
})
export type CostingSettings = z.infer<typeof CostingSettings>

export const UseToday = z.array(
  z.object({
    ingredientId: Id,
    name: z.string(),
    nameAr: z.string().nullable(),
    baseUnit: z.enum(['g', 'ml', 'pc']),
    qty: z.int(),
    expiresOn: IsoDate,
    valueFils: z.int(),
    dishes: z.array(
      z.object({
        menuItemId: Id,
        name: z.string(),
        nameAr: z.string().nullable(),
        /** How many could be made from what spoils. */
        portions: z.int(),
        priceFils: z.int(),
        /** A price to offer it at today, and what one would then earn over its ingredients. */
        specialFils: z.int(),
        marginFils: z.int(),
        incomplete: z.boolean(),
      }),
    ),
  }),
)
export type UseToday = z.infer<typeof UseToday>

const Tally = { checks: z.int(), overBp: z.int(), extraQty: z.int() }
export const PortionCheckChoices = z.object({
  dishes: z.array(
    z.object({
      menuItemId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      ingredients: z.array(
        z.object({ ingredientId: Id, name: z.string(), nameAr: z.string().nullable(), qty: z.int() }),
      ),
    }),
  ),
  cooks: z.array(z.object({ id: Id, name: z.string() })),
})
export type PortionCheckChoices = z.infer<typeof PortionCheckChoices>
export const PortionCheckInput = z.object({
  id: Id,
  menuItemId: Id,
  ingredientId: Id,
  /** What the plate holds, milli grams. */
  weighedQty: z.int().min(0).max(100_000_000),
  cookId: Id.nullish(),
})
export const PortionReport = z.object({
  cooks: z.array(z.object({ cookId: Id, name: z.string(), ...Tally })),
  dishes: z.array(
    z.object({
      menuItemId: Id,
      ingredientId: Id,
      dish: z.string(),
      dishAr: z.string().nullable(),
      ingredient: z.string(),
      ingredientAr: z.string().nullable(),
      ...Tally,
      plates: z.int(),
      costFils: z.int(),
    }),
  ),
})
export type PortionReport = z.infer<typeof PortionReport>

export const CountKind = z.enum(['full', 'daily', 'place', 'tonight'])
export const Count = z.object({
  id: Id,
  kind: CountKind,
  status: z.enum(['open', 'submitted', 'approved', 'cancelled']),
  createdAt: IsoDateTime,
  startedBy: z.string().nullable(),
  lines: z.int(),
  counted: z.int(),
})
export type Count = z.infer<typeof Count>
export const CountLine = z.object({
  ingredientId: Id,
  placeId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  baseUnit: BaseUnitCode,
  bottleQty: z.int().nullable(),
  bottleFullG: z.int().nullable(),
  bottleTareG: z.int().nullable(),
  packs: z.array(Pack),
  countedQty: z.int().nullable(),
  countedBy: z.string().nullable(),
})
export type CountLine = z.infer<typeof CountLine>
/** A printed code as a scanner gives it: digits on most packs, letters on some. */
export const Barcode = z
  .string()
  .trim()
  .min(4)
  .max(64)
  .regex(/^[0-9A-Za-z-]+$/)
export const CountSheet = z.object({
  count: Count,
  places: z.array(Place),
  /** In walking order, where one was set. */
  lines: z.array(CountLine),
  barcodes: z.array(z.object({ code: z.string(), ingredientId: Id })),
})
export const CountReview = z.object({
  count: Count,
  lines: z.array(
    CountLine.extend({ expectedQty: z.int(), differenceQty: z.int(), differenceFils: z.int().nullable() }),
  ),
  totalFils: z.int().nullable(),
})

export const WASTE_REASONS = [
  'expired',
  'spoiled',
  'dropped',
  'broken',
  'kitchen_mistake',
  'returned_by_guest',
  'recalled',
  'order_cancelled',
  'other',
] as const
export const WasteReason = z.enum(WASTE_REASONS)

export const UsageInput = z
  .object({
    ...Sending,
    kind: z.enum(['waste', 'staff_meal']),
    ingredientId: Id.nullish(),
    menuItemId: Id.nullish(),
    /** Milli base units of the ingredient, or thousandths of a portion of the dish. */
    qty: PositiveQty,
    reason: WasteReason.nullish(),
    note: OptionalText,
    photoFileId: Id.nullish(),
    placeId: Id.nullish(),
  })
  .refine((u) => !u.ingredientId !== !u.menuItemId, { path: ['ingredientId'], message: 'Choose one thing' })
  .refine((u) => u.kind !== 'waste' || u.reason, { path: ['reason'], message: 'Say why it was wasted' })
export type UsageInput = z.input<typeof UsageInput>

export const ProductionInput = z.object({
  ...Sending,
  ingredientId: Id,
  /** What the ingredients were measured for. */
  plannedQty: PositiveQty,
  /** What came out. Left out: as planned. */
  actualQty: PositiveQty.nullish(),
  placeId: Id.nullish(),
  expiresOn: IsoDate.nullish(),
})

/** `already` is set when this form had been saved before: what is there. */
export const Recorded = z.object({
  ok: z.literal(true),
  already: z
    .object({
      name: z.string(),
      nameAr: z.string().nullable(),
      qty: z.int(),
      baseUnit: BaseUnitCode.nullable(),
      at: IsoDateTime,
    })
    .optional(),
})

export const LogEntry = z.object({
  id: Id,
  at: IsoDateTime,
  kind: z.enum(['waste', 'staff_meal', 'production']),
  name: z.string(),
  nameAr: z.string().nullable(),
  qty: z.int(),
  /** Null for dishes, which are counted in portions. */
  baseUnit: BaseUnitCode.nullable(),
  reason: WasteReason.nullable(),
  by: z.string().nullable(),
  photoFileId: Id.nullable(),
  valueFils: z.int().nullable(),
})
export type LogEntry = z.infer<typeof LogEntry>

const TransferLines = z
  .array(z.object({ ingredientId: Id, qty: Qty }))
  .min(1)
  .max(100)
export const Transfer = z.object({
  id: Id,
  number: z.int(),
  fromBranchId: Id,
  toBranchId: Id,
  status: z.enum(['requested', 'sent', 'received', 'cancelled']),
  createdAt: IsoDateTime,
  note: z.string().nullable(),
  lines: z.array(
    z.object({
      ingredientId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: BaseUnitCode,
      requestedQty: z.int().nullable(),
      sentQty: z.int().nullable(),
      receivedQty: z.int().nullable(),
    }),
  ),
  /** What the receiving branch did not take, and why. */
  refusal: z
    .object({ reason: z.string(), photoFileIds: z.array(Id), byName: z.string().nullable() })
    .nullable(),
})
export type Transfer = z.infer<typeof Transfer>

/** A recipe as one side saved it. */
export const RecipeSide = z.object({
  versionId: Id,
  savedAt: IsoDateTime,
  lines: z.array(
    z.object({
      name: z.string(),
      nameAr: z.string().nullable(),
      baseUnit: BaseUnitCode,
      qty: z.int(),
      mode: z.enum(['add', 'remove']),
    }),
  ),
})

/** The few things about an ingredient that two people can set differently. */
export const IngredientSide = z.object({
  name: z.string(),
  nameAr: z.string().nullable(),
  category: IngredientCategory,
  usableBp: z.int(),
  allergens: z.array(Allergen),
  storage: Storage,
  status: z.enum(['active', 'archived']),
})

export const Decisions = z.object({
  /** The same recipe saved on both servers while apart. */
  recipes: z.array(
    z.object({
      kind: RecipeKind,
      targetId: Id,
      version: z.int(),
      name: z.string(),
      nameAr: z.string().nullable(),
      inUse: RecipeSide,
      other: RecipeSide,
    }),
  ),
  /** The same ingredient changed on both servers. One change is in use, the other was set aside. */
  ingredients: z.array(z.object({ id: Id, ingredientId: Id, inUse: IngredientSide, other: IngredientSide })),
  /** Ingredients with the same name, which are probably one thing. */
  doubles: z.array(
    z.object({ ingredients: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })) }),
  ),
})
export type Decisions = z.infer<typeof Decisions>

export const Period = z.object({ from: IsoDate, to: IsoDate })
export const VarianceRow = z.object({
  ingredientId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  baseUnit: BaseUnitCode,
  /** What recipes say sold dishes used. */
  soldQty: z.int(),
  preparedQty: z.int(),
  wasteQty: z.int(),
  staffQty: z.int(),
  /** Counted minus expected. Negative means it is missing. */
  differenceQty: z.int(),
  differenceFils: z.int(),
  wasteFils: z.int(),
})
export type VarianceRow = z.infer<typeof VarianceRow>
export const Variance = z.object({
  rows: z.array(VarianceRow),
  missingFils: z.int(),
  wasteFils: z.int(),
  counts: z.int(),
})

export type Variance = z.infer<typeof Variance>

export const MenuGroup = z.enum(['star', 'popular', 'profitable', 'weak'])
export const MenuEngineering = z.object({
  rows: z.array(
    z.object({
      menuItemId: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      sold: z.number(),
      marginFils: z.int(),
      totalMarginFils: z.int(),
      costFils: z.int(),
      netPriceFils: z.int(),
      group: MenuGroup,
      incomplete: z.boolean(),
    }),
  ),
  totalMarginFils: z.int(),
  /** Dishes sold without a recipe, so they are not in the picture. */
  withoutRecipe: z.int(),
})

export type MenuEngineering = z.infer<typeof MenuEngineering>

const view = 'stock.view' as const
export const BookEntry = z.object({
  menuItemId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  approved: z.boolean(),
})
export type BookEntry = z.infer<typeof BookEntry>
/** The languages kitchen staff read their screens in. */
export const CookLanguage = z.enum(['en', 'ar', 'hi', 'ur', 'bn', 'tl', 'ml', 'ne', 'ta'])
export type CookLanguage = z.infer<typeof CookLanguage>

export const BookPage = BookEntry.extend({
  /** The steps written again for cooks who read another language. stale: the recipe changed since. */
  translations: z.array(z.object({ language: CookLanguage, text: z.string(), stale: z.boolean() })),
  ingredients: z.array(
    z.object({ name: z.string(), nameAr: z.string().nullable(), qty: z.int(), unit: z.string() }),
  ),
  steps: z.array(z.string()),
  photos: z.array(z.object({ id: Id, fileId: Id })),
  approvedBy: z.string().nullable(),
  approvedAt: IsoDateTime.nullable(),
})
export type BookPage = z.infer<typeof BookPage>

export const YieldInput = z.object({
  /** What was weighed before trimming, and what was left to use. Milli base units. */
  inQty: PositiveQty,
  outQty: PositiveQty,
  note: OptionalText,
  /** One per filled-in form: sent again after a lost answer, it counts once. */
  sendingKey: Id,
})
export type YieldInput = z.infer<typeof YieldInput>

export const YieldBook = z.object({
  /** The share the recipes and costs use now. */
  usableBp: z.int(),
  /** What the last weighings show. Null before the first. */
  suggestedBp: z.int().nullable(),
  /** Micro-AED per usable base unit, for those who may see costs. */
  usableCostMicro: z.int().nullable(),
  suggestedCostMicro: z.int().nullable(),
  tests: z.array(
    z.object({
      id: Id,
      at: IsoDateTime,
      byName: z.string(),
      inQty: z.int(),
      outQty: z.int(),
      usableBp: z.int(),
      note: z.string().nullable(),
    }),
  ),
})
export type YieldBook = z.infer<typeof YieldBook>

export const stockApi = {
  yieldBook: endpoint({
    method: 'GET',
    path: '/stock/ingredients/:id/yield',
    summary: 'Yield tests of one ingredient and the usable share they show',
    access: 'stock.view',
    scope: 'branch',
    params: z.object({ id: Id }),
    response: YieldBook,
  }),
  recordYield: endpoint({
    method: 'POST',
    path: '/stock/ingredients/:id/yield',
    summary: 'Write down what went in and what came out usable',
    access: 'stock.waste',
    scope: 'branch',
    params: z.object({ id: Id }),
    body: YieldInput,
    response: YieldBook,
  }),
  applyYield: endpoint({
    method: 'PUT',
    path: '/stock/ingredients/:id/yield',
    summary: 'Use a weighed share in recipes and costs',
    access: 'stock.recipes',
    scope: 'branch',
    // The share is the company's: every branch costs by it.
    wholeCompany: true,
    params: z.object({ id: Id }),
    body: z.object({ usableBp: UsableBp }),
    response: YieldBook,
  }),
  saveRecipeSteps: endpoint({
    method: 'PUT',
    path: '/stock/recipe-book/:id/steps/:language',
    summary: 'Write the steps of a dish in a cook’s language, one step a line. Empty takes them away',
    access: 'stock.recipes',
    wholeCompany: true,
    params: z.object({ id: Id, language: CookLanguage }),
    body: z.object({ text: z.string().trim().max(4000) }),
    response: BookPage,
  }),
  recipeBook: endpoint({
    method: 'GET',
    path: '/stock/recipe-book',
    summary: 'The dishes that have a recipe, for the kitchen',
    access: 'stock.recipe_book',
    response: z.array(BookEntry),
  }),
  recipeBookPage: endpoint({
    method: 'GET',
    path: '/stock/recipe-book/:id',
    summary: 'How one dish is made: amounts, steps and photos, no costs',
    access: 'stock.recipe_book',
    params: z.object({ id: Id }),
    response: BookPage,
  }),
  approveRecipe: endpoint({
    method: 'POST',
    path: '/stock/recipe-book/:id/approve',
    summary: 'Approve a recipe, which locks it, or unlock it again',
    access: 'stock.approve_recipes',
    wholeCompany: true,
    params: z.object({ id: Id }),
    body: z.object({ approved: z.boolean() }),
    response: BookPage,
  }),
  addRecipePhoto: endpoint({
    method: 'POST',
    path: '/stock/recipe-book/:id/photos',
    summary: 'Add a photo of the finished dish or of a step',
    access: 'stock.recipes',
    wholeCompany: true,
    params: z.object({ id: Id }),
    body: z.object({ fileId: Id }),
    response: BookPage,
  }),
  removeRecipePhoto: endpoint({
    method: 'POST',
    path: '/stock/recipe-book/photos/:id/remove',
    summary: 'Take a photo out of the book',
    access: 'stock.recipes',
    wholeCompany: true,
    params: z.object({ id: Id }),
    response: Ok,
  }),

  list: endpoint({
    method: 'GET',
    path: '/stock/ingredients',
    summary: 'Every ingredient with what this branch has',
    access: view,
    scope: 'branch',
    response: z.array(StockRow),
  }),
  detail: endpoint({
    method: 'GET',
    path: '/stock/ingredients/:id',
    summary: 'One ingredient: places, batches, history and price history',
    access: view,
    scope: 'branch',
    params: IdParams,
    response: IngredientDetail,
  }),
  priceCheck: endpoint({
    method: 'GET',
    path: '/stock/ingredients/:id/price-check',
    summary: 'Whether a price is well above the last three bills, and which dishes it hurts',
    access: 'stock.view_cost',
    params: IdParams,
    query: z.object({
      qty: z.coerce.number().int().positive(),
      netFils: z.coerce.number().int().min(0),
    }),
    response: PriceCheck,
  }),
  saveIngredient: endpoint({
    method: 'PUT',
    path: '/stock/ingredients/:id',
    summary: 'Add or change an ingredient',
    access: 'stock.manage',
    wholeCompany: true,
    params: IdParams,
    body: IngredientInput,
    response: Ingredient,
  }),
  saveLevel: endpoint({
    method: 'PUT',
    path: '/stock/ingredients/:id/level',
    summary: 'Set the reorder level of this branch',
    access: 'stock.manage',
    scope: 'branch',
    params: IdParams,
    body: LevelInput,
    response: Ok,
  }),
  places: endpoint({
    method: 'GET',
    path: '/stock/places',
    summary: 'Storage places of this branch',
    access: view,
    scope: 'branch',
    response: z.array(Place),
  }),
  cold: endpoint({
    method: 'GET',
    path: '/stock/cold',
    summary: 'Fridges and freezers that are too warm: what is inside, what it is worth, what to move first',
    access: view,
    scope: 'branch',
    response: ColdReport,
  }),
  setUnitPlace: endpoint({
    method: 'PUT',
    path: '/stock/cold/:id',
    summary: 'Say which storage place a fridge or freezer is',
    access: 'stock.manage',
    scope: 'branch',
    params: IdParams,
    body: z.object({ placeId: Id.nullable() }),
    response: Ok,
  }),
  savePlace: endpoint({
    method: 'PUT',
    path: '/stock/places/:id',
    summary: 'Add or rename a storage place',
    access: 'stock.manage',
    scope: 'branch',
    params: IdParams,
    body: PlaceInput,
    response: Place,
  }),
  importRows: endpoint({
    method: 'POST',
    path: '/stock/import',
    summary: 'Import ingredients, reorder levels and opening stock',
    access: 'stock.manage',
    scope: 'branch',
    body: z.object({ rows: z.array(StockImportRow).min(1).max(1000) }),
    response: z.object({ created: z.int(), updated: z.int(), opened: z.int() }),
  }),

  dishes: endpoint({
    method: 'GET',
    path: '/stock/dishes',
    summary: 'Every menu item with what it costs to make',
    access: 'stock.view_cost',
    response: z.array(DishCost),
  }),
  recipe: endpoint({
    method: 'GET',
    path: '/stock/recipes/:kind/:id',
    summary: 'The current recipe of a dish, option or prepared item',
    access: view,
    params: z.object({ kind: RecipeKind, id: Id }),
    response: RecipeDetail,
  }),
  saveRecipe: endpoint({
    method: 'PUT',
    path: '/stock/recipes/:kind/:id',
    summary: 'Save a recipe as a new version',
    access: 'stock.recipes',
    wholeCompany: true,
    params: z.object({ kind: RecipeKind, id: Id }),
    body: RecipeInput,
    response: RecipeDetail,
  }),
  withdrawRecipe: endpoint({
    method: 'POST',
    path: '/stock/recipes/:kind/:id/withdraw',
    summary: 'Call off a recipe change set for a later day',
    access: 'stock.recipes',
    wholeCompany: true,
    params: z.object({ kind: RecipeKind, id: Id }),
    body: z.object({ effectiveFrom: IsoDate }),
    response: RecipeDetail,
  }),
  priceShock: endpoint({
    method: 'GET',
    path: '/stock/price-shock',
    summary: 'Dishes that a dearer bill of the last 30 days pushed past the cost target',
    access: 'stock.view_cost',
    response: PriceShock,
  }),
  alternatives: endpoint({
    method: 'GET',
    path: '/stock/ingredients/:id/alternatives',
    summary: 'What could stand in for an ingredient, with its allergens and cost',
    access: 'stock.view',
    scope: 'branch',
    params: IdParams,
    response: Alternatives,
  }),
  substitutes: endpoint({
    method: 'GET',
    path: '/stock/substitutes',
    summary: 'What may stand in for what, and what is in use here',
    access: view,
    scope: 'branch',
    response: z.array(Substitute),
  }),
  saveSubstitute: endpoint({
    method: 'PUT',
    path: '/stock/substitutes/:id',
    summary: 'Add or change what may stand in for an ingredient',
    access: 'stock.recipes',
    wholeCompany: true,
    params: IdParams,
    body: SubstituteInput,
    response: Ok,
  }),
  startSubstitute: endpoint({
    method: 'POST',
    path: '/stock/substitutes/:id/start',
    summary: 'Use the stand-in in this branch from now',
    access: 'stock.waste',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  stopSubstitute: endpoint({
    method: 'POST',
    path: '/stock/substitutes/:id/stop',
    summary: 'Back to the usual ingredient in this branch',
    access: 'stock.waste',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  costing: endpoint({
    method: 'GET',
    path: '/stock/costing',
    summary: 'How ingredient cost is worked out',
    access: 'stock.view_cost',
    response: CostingSettings,
  }),
  previewCosting: endpoint({
    method: 'POST',
    path: '/stock/costing/preview',
    summary: 'What each dish would cost with another method',
    access: 'stock.recipes',
    only: 'cloud',
    body: z.object({ method: CostingMethodInput }),
    response: z.array(DishRef.extend({ beforeFils: z.int(), afterFils: z.int() })),
  }),
  saveCosting: endpoint({
    method: 'PUT',
    path: '/stock/costing',
    summary: 'Change how ingredient cost is worked out',
    access: 'stock.recipes',
    wholeCompany: true,
    only: 'cloud',
    body: CostingSettings,
    response: CostingSettings,
  }),

  counts: endpoint({
    method: 'GET',
    path: '/stock/counts',
    summary: 'Stock counts of this branch',
    access: 'stock.count',
    scope: 'branch',
    response: z.array(Count),
  }),
  portionChoices: endpoint({
    method: 'GET',
    path: '/stock/portion-checks/choices',
    summary: 'What can be weighed, and who may have cooked it',
    access: 'stock.count',
    scope: 'branch',
    response: PortionCheckChoices,
  }),
  recordPortionCheck: endpoint({
    method: 'POST',
    path: '/stock/portion-checks',
    summary: 'A portion put on the scale',
    access: 'stock.count',
    scope: 'branch',
    body: PortionCheckInput,
    response: z.object({ overQty: z.int() }),
  }),
  portionReport: endpoint({
    method: 'GET',
    path: '/stock/portion-checks/report',
    summary: 'Weighed portions against recipes over four weeks',
    access: 'stock.view_cost',
    scope: 'branch',
    response: PortionReport,
  }),
  useToday: endpoint({
    method: 'GET',
    path: '/stock/use-today',
    summary: 'What spoils within two days, and what to cook with it',
    access: 'stock.view_cost',
    scope: 'branch',
    response: UseToday,
  }),
  startCount: endpoint({
    method: 'POST',
    path: '/stock/counts',
    summary: 'Start a count',
    access: 'stock.count',
    scope: 'branch',
    body: z.object({ kind: CountKind, placeId: Id.nullish() }),
    response: z.object({ id: Id }),
  }),
  countSheet: endpoint({
    method: 'GET',
    path: '/stock/counts/:id',
    summary: 'What to count. Expected quantities are not shown',
    access: 'stock.count',
    scope: 'branch',
    params: IdParams,
    response: CountSheet,
  }),
  countLine: endpoint({
    method: 'PUT',
    path: '/stock/counts/:id/lines',
    summary: 'Enter what is on one shelf',
    access: 'stock.count',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      ingredientId: Id,
      placeId: Id,
      qty: Qty.nullable(),
      /** For an entry sent late, such as after a lost connection: how long ago it was counted. */
      ageSeconds: z.int().min(0).max(604_800).optional(),
    }),
    response: Ok,
  }),
  arrangeShelf: endpoint({
    method: 'PUT',
    path: '/stock/shelf-order',
    summary: 'The order in which the things on a shelf are walked past',
    access: 'stock.count',
    scope: 'branch',
    body: z.object({ ingredientIds: z.array(Id).min(1).max(500) }),
    response: Ok,
  }),
  linkBarcode: endpoint({
    method: 'PUT',
    path: '/stock/barcodes/:code',
    summary: 'Say which ingredient a printed code stands for',
    access: 'stock.count',
    params: z.object({ code: Barcode }),
    body: z.object({ ingredientId: Id }),
    response: Ok,
  }),
  submitCount: endpoint({
    method: 'POST',
    path: '/stock/counts/:id/submit',
    summary: 'Finish counting and send for approval',
    access: 'stock.count',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  reviewCount: endpoint({
    method: 'GET',
    path: '/stock/counts/:id/review',
    summary: 'Differences and their value',
    access: 'stock.approve_count',
    scope: 'branch',
    params: IdParams,
    response: CountReview,
  }),
  closeCount: endpoint({
    method: 'POST',
    path: '/stock/counts/:id/close',
    summary: 'Approve the differences, send back for recounting, or cancel',
    access: 'stock.approve_count',
    scope: 'branch',
    params: IdParams,
    body: z.object({ action: z.enum(['approve', 'reopen', 'cancel']) }),
    response: Ok,
  }),

  log: endpoint({
    method: 'GET',
    path: '/stock/log',
    summary: 'Recent waste, staff meals and preparation',
    access: 'stock.waste',
    scope: 'branch',
    response: z.array(LogEntry),
  }),
  recordUsage: endpoint({
    method: 'POST',
    path: '/stock/usage',
    summary: 'Record waste or a staff meal',
    access: 'stock.waste',
    scope: 'branch',
    body: UsageInput,
    response: Recorded,
  }),
  produce: endpoint({
    method: 'POST',
    path: '/stock/production',
    summary: 'Record a batch of a prepared item',
    access: 'stock.waste',
    scope: 'branch',
    body: ProductionInput,
    response: Recorded,
  }),
  /** Things that can be chosen when recording, without any cost information. */
  choices: endpoint({
    method: 'GET',
    path: '/stock/choices',
    summary: 'Ingredients and dishes to pick from',
    access: view,
    scope: 'branch',
    response: z.object({ ingredients: z.array(Ingredient), dishes: z.array(DishRef) }),
  }),

  transfers: endpoint({
    method: 'GET',
    path: '/stock/transfers',
    summary: 'Stock sent to and from this branch',
    access: 'stock.transfer',
    scope: 'branch',
    response: z.array(Transfer),
  }),
  createTransfer: endpoint({
    method: 'POST',
    path: '/stock/transfers',
    summary: 'Send stock to another branch, or ask another branch for it',
    access: 'stock.transfer',
    scope: 'branch',
    body: z.object({
      direction: z.enum(['send', 'request']),
      otherBranchId: Id,
      note: OptionalText,
      lines: TransferLines,
    }),
    response: z.object({ id: Id }),
  }),
  moveTransfer: endpoint({
    method: 'POST',
    path: '/stock/transfers/:id',
    summary: 'Send what was asked for, receive it, or cancel',
    access: 'stock.transfer',
    scope: 'branch',
    params: IdParams,
    body: z.object({
      action: z.enum(['send', 'receive', 'cancel']),
      lines: z.array(z.object({ ingredientId: Id, qty: Qty })).default([]),
      /** The receiving branch says why it refuses goods, or takes fewer. */
      reason: OptionalText,
      photoFileIds: z.array(Id).max(6).default([]),
    }),
    response: Ok,
  }),

  decisions: endpoint({
    method: 'GET',
    path: '/stock/decisions',
    summary: 'What was changed twice, or exists twice',
    access: 'stock.manage',
    only: 'cloud',
    response: Decisions,
  }),
  decideRecipe: endpoint({
    method: 'POST',
    path: '/stock/decisions/recipe',
    summary: 'Choose which of two recipes counts',
    access: 'stock.recipes',
    wholeCompany: true,
    only: 'cloud',
    body: z.object({ kind: RecipeKind, targetId: Id, version: z.int(), use: z.enum(['inUse', 'other']) }),
    response: Ok,
  }),
  decideIngredient: endpoint({
    method: 'POST',
    path: '/stock/decisions/ingredient',
    summary: 'Choose which of two changes to an ingredient counts',
    access: 'stock.manage',
    wholeCompany: true,
    only: 'cloud',
    body: z.object({ id: Id, use: z.enum(['inUse', 'other']) }),
    response: Ok,
  }),
  joinIngredients: endpoint({
    method: 'POST',
    path: '/stock/ingredients/join',
    summary: 'Join two ingredients that are the same thing',
    access: 'stock.manage',
    wholeCompany: true,
    only: 'cloud',
    body: z.object({ keepId: Id, otherId: Id }),
    response: Ok,
  }),

  movePlace: endpoint({
    method: 'POST',
    path: '/stock/move',
    summary: 'Move stock from one store room to another',
    access: 'stock.count',
    scope: 'branch',
    body: z.object({ ingredientId: Id, fromPlaceId: Id, toPlaceId: Id, qty: Qty.min(1) }),
    response: Ok,
  }),

  variance: endpoint({
    method: 'GET',
    path: '/stock/variance',
    summary: 'Expected against actual use, biggest loss first',
    access: 'stock.view_cost',
    scope: 'branch',
    query: Period,
    response: Variance,
  }),
  menuEngineering: endpoint({
    method: 'GET',
    path: '/stock/menu-engineering',
    summary: 'Popularity against margin',
    access: 'stock.view_cost',
    scope: 'branch',
    query: Period,
    response: MenuEngineering,
  }),
}
