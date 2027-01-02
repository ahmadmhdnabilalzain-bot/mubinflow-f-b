import { type CostingMethodInput, CostingSettings } from '@mubinflow/contracts'
import { costFromBills, localDate, type UnitCostMicro, unitCostFrom } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { type Book, type IngredientFacts, type Recipe, unitCosts } from '../domain/recipes.ts'
import { mergedInto } from './merged.ts'

export const SETTINGS_KEY = 'stock.costing'
export const DEFAULT_SETTINGS: CostingSettings = {
  method: { kind: 'average_of_last', bills: 3, weighting: 'weighted' },
  targetCostBp: 3_000,
  alertRiseBp: 500,
  billRiseBp: 1_000,
  belowZero: 'allow',
}

export const costingSettings = (ctx: Ctx) => ctx.setting(SETTINGS_KEY, CostingSettings, DEFAULT_SETTINGS)

/** Not called off: neither this row nor a later one for the same day says so. */
export const standing = sql<boolean>`(not stock.recipe_version.withdrawn and not exists (
  select 1 from stock.recipe_version w
  where w.kind = stock.recipe_version.kind and w.target_id = stock.recipe_version.target_id and w.withdrawn
    and w.effective_from = stock.recipe_version.effective_from and w.version > stock.recipe_version.version))`

/** A recipe version that has started to apply. The latest to start is the recipe; one set for later waits. */
export const inForce = (ctx: Ctx) =>
  sql<boolean>`(stock.recipe_version.effective_from is null
    or stock.recipe_version.effective_from <= ${localDate(ctx.now)}) and ${standing}`

export interface LoadedBook extends Book {
  ingredients: Map<
    string,
    IngredientFacts & {
      name: string
      nameAr: string | null
      allergens: string[]
      baseUnit: string
      category: string
      containsPork: boolean
    }
  >
  recipes: Map<string, Recipe & { version: number; method: string | null }>
  /** Cost of one base unit from what was bought. Null when never bought. */
  bought(id: string): UnitCostMicro | null
  guessed: ReadonlySet<string>
  unit: ReturnType<typeof unitCosts>
}

const key = (kind: string, id: string) => `${kind}:${id}`

/** Everything needed to work out quantities and costs: ingredients, current recipes and what was paid. */
export async function loadBook(
  ctx: Ctx,
  method?: CostingMethodInput,
  /** Without prices when only quantities are wanted: it is read often. */
  /** examples: a typical price stands in for what was never bought. For the screen of dish costs alone. */
  options: { prices: boolean; examples?: boolean } = { prices: true },
): Promise<LoadedBook> {
  const used = method ?? (await costingSettings(ctx)).method
  const ingredients = await ctx.tx
    .selectFrom('stock.ingredient')
    .select([
      'id',
      'name',
      'nameAr',
      'kind',
      'stocked',
      'usableBp',
      'category',
      'allergens',
      'baseUnit',
      'containsPork',
    ])
    .execute()
  const versions = await ctx.tx
    .selectFrom('stock.recipeVersion')
    .distinctOn(['kind', 'targetId'])
    .select(['kind', 'targetId', 'version', 'outputQty', 'scaleBp', 'method', 'lines'])
    .where(inForce(ctx))
    .orderBy('kind')
    .orderBy('targetId')
    .orderBy('effectiveFrom', (order) => order.desc().nullsLast())
    .orderBy('version', 'desc')
    .orderBy('id', 'desc')
    .execute()
  // The newest twelve bills of each ingredient are as far back as any method looks.
  const prices = !options.prices
    ? { rows: [] }
    : await sql<{ ingredientId: string; date: string; netFils: number; qty: number }>`
    select ingredient_id, date, net_fils, qty from (
      select ingredient_id, date, net_fils, qty, created_at, line_key,
             row_number() over (partition by ingredient_id order by date desc, created_at desc, line_key desc) as n
      from stock.price_net) p
    where n <= 12 order by ingredient_id, date, created_at, line_key`.execute(ctx.tx)
  // Bills entered under a joined name count for the ingredient that stayed.
  const merged = await mergedInto(ctx)
  const priceRows = Map.groupBy(
    prices.rows.toSorted((a, b) => a.date.localeCompare(b.date)),
    (p) => merged.get(p.ingredientId) ?? p.ingredientId,
  )
  const averages = new Map(
    (await ctx.tx.selectFrom('stock.average').select(['ingredientId', 'unitCostMicro']).execute()).map(
      (a) => [a.ingredientId, a.unitCostMicro],
    ),
  )
  // Goods that arrived but have no bill yet are costed at the delivery price. The last delivery is looked up for each
  // ingredient by itself, through the index: there are far more movements than ingredients.
  const delivered = !options.prices
    ? []
    : await ctx.tx
        .selectFrom('stock.ingredient as i')
        .innerJoinLateral(
          (eb) =>
            eb
              .selectFrom('stock.movement as m')
              .select(['m.qty', 'm.valueMicro'])
              .whereRef('m.ingredientId', '=', 'i.id')
              .where('m.kind', '=', 'receipt')
              .where('m.valueMicro', '>', 0)
              .orderBy('m.at', 'desc')
              .limit(1)
              .as('last'),
          (join) => join.onTrue(),
        )
        .select(['i.id as ingredientId', 'last.qty', 'last.valueMicro'])
        .execute()
  const fromDelivery = new Map(
    delivered.map((d) => [d.ingredientId, unitCostFrom(Math.round(d.valueMicro / 10_000), d.qty)]),
  )

  const examples = new Map(
    options.examples
      ? (
          await ctx.tx.selectFrom('stock.examplePrice').select(['ingredientId', 'netFils', 'qty']).execute()
        ).map((e) => [e.ingredientId, unitCostFrom(e.netFils, e.qty)])
      : [],
  )
  /** Ingredients whose cost came from an example, as the costing asked for them. */
  const guessed = new Set<string>()

  const bought = (asked: string): UnitCostMicro | null => {
    const id = merged.get(asked) ?? asked
    const rows = priceRows.get(id)
    if (!rows) {
      const real = fromDelivery.get(id) ?? null
      if (real !== null) return real
      const example = examples.get(id) ?? null
      if (example !== null) guessed.add(asked)
      return example
    }
    if (used.kind === 'weighted_average')
      return averages.get(id) ?? costFromBills(rows, { kind: 'last_bill' })
    return costFromBills(rows, used)
  }
  const book = {
    ingredients: new Map(
      ingredients.map((i) => [
        i.id,
        { ...i, kind: i.kind as 'bought' | 'prepared', packaging: i.category === 'packaging' },
      ]),
    ),
    recipes: new Map(
      versions.map((v) => [
        key(v.kind, v.targetId),
        v as unknown as Recipe & { version: number; method: string | null },
      ]),
    ),
    ingredient: (id: string) => book.ingredients.get(id),
    recipe: (kind: string, id: string) => book.recipes.get(key(kind, id)),
    bought,
    guessed,
  } as unknown as LoadedBook
  book.unit = unitCosts(book, bought)
  return book
}
