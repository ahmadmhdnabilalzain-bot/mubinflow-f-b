import type {
  Allergen,
  CostingMethodInput,
  CostingSettings,
  DishCost,
  EventPayload,
  RecipeDetail,
  RecipeInput,
  RecipeKind,
  RecipeVersion,
} from '@mubinflow/contracts'
import { formatAed, localDate, microToFils } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { clearHealthyApproval, itemIndex } from '../../catalog/index.ts'
import { allIngredients, type Book, price, unitCosts, usableQuantities } from '../domain/recipes.ts'
import { priceForTarget, withoutVat } from '../domain/stock.ts'
import { costingSettings, type LoadedBook, loadBook, SETTINGS_KEY, standing } from './book.ts'
import { recipesChanged } from './portions.ts'
import { assertUnlocked } from './recipe-book.ts'
import { bookInUse, refreshAllSubstituteAllergens } from './substitutes.ts'

type SoldItem = EventPayload<'ordering.lines_sent'>['lines'][number]

/** The base recipe of a dish costed: one portion, or one kilogram when sold by weight. */
function costOfDish(book: LoadedBook, menuItemId: string, byWeight: boolean) {
  const usable = usableQuantities(book, {
    menuItemId,
    qty: byWeight ? 1_000_000 : 1_000,
    byWeight,
    options: [],
  })
  if (!usable) return { costFils: 0, incomplete: false, hasRecipe: false }
  const priced = price(book, usable, book.unit)
  return { costFils: microToFils(priced.totalMicro), incomplete: priced.incomplete, hasRecipe: true }
}

/** Every menu item with its cost today. */
export async function dishCosts(ctx: Ctx, method?: CostingMethodInput): Promise<DishCost[]> {
  const settings = await costingSettings(ctx)
  const book = await loadBook(ctx, method, { prices: true, examples: true })
  const items = await itemIndex(ctx)
  return items
    .filter((i) => i.status === 'active')
    .map((item) => {
      const cost = costOfDish(book, item.id, item.soldBy === 'weight')
      const net = withoutVat(item.priceFils)
      const known = cost.hasRecipe && net > 0
      return {
        menuItemId: item.id,
        name: item.name,
        nameAr: item.nameAr,
        section: item.sectionNames[0] ?? '',
        soldBy: item.soldBy,
        priceFils: item.priceFils,
        netPriceFils: net,
        ...cost,
        example: [...allIngredients(book, book.recipes.get(`item:${item.id}`)?.lines ?? [])].some((id) =>
          book.guessed.has(id),
        ),
        unmarkedAllergens: allergensIn(book, book.recipes.get(`item:${item.id}`)?.lines ?? []).filter(
          (a) => !item.allergens.includes(a),
        ),
        costBp: known ? Math.round((cost.costFils * 10_000) / net) : null,
        marginFils: known ? net - cost.costFils : null,
        suggestedPriceFils: known ? priceForTarget(cost.costFils, settings.targetCostBp) : null,
        options: item.options.map((o) => ({
          id: o.id,
          groupName: o.groupName,
          name: o.name,
          nameAr: o.nameAr,
          hasRecipe: book.recipes.has(`option:${o.id}`),
        })),
      }
    })
}

/** Cost per portion (per kg when sold by weight) of menu items. Items without a recipe say so. */
export async function costOf(
  ctx: Ctx,
  menuItemIds: readonly string[],
): Promise<Map<string, { costFils: number; incomplete: boolean; hasRecipe: boolean }>> {
  const book = await loadBook(ctx)
  const weight = new Set((await itemIndex(ctx)).filter((i) => i.soldBy === 'weight').map((i) => i.id))
  return new Map(menuItemIds.map((id) => [id, costOfDish(book, id, weight.has(id))]))
}

/**
 * The allergens in each menu item's own recipe, including what is inside prepared items. Items without a recipe are
 * left out: nothing is known about them, which is not the same as no allergens.
 */
export async function allergensOf(
  ctx: Ctx,
  menuItemIds: readonly string[],
): Promise<Map<string, Allergen[]>> {
  // No prices: only what is in them is wanted, and a guest's menu reads this often.
  const book = await loadBook(ctx, undefined, { prices: false })
  const found = new Map<string, Allergen[]>()
  for (const id of menuItemIds) {
    const recipe = book.recipes.get(`item:${id}`)
    if (recipe) found.set(id, allergensIn(book, recipe.lines))
  }
  return found
}

function allergensIn(book: LoadedBook, lines: Parameters<typeof allIngredients>[1]): Allergen[] {
  const all = new Set<string>()
  for (const ingredientId of allIngredients(book, lines)) {
    for (const a of book.ingredients.get(ingredientId)?.allergens ?? []) all.add(a)
  }
  return [...all].sort() as Allergen[]
}

/** What these lines would cost if they were sent now. Nothing is stored. */
export async function expectedCost(
  ctx: Ctx,
  lines: readonly SoldItem[],
): Promise<{ lines: { lineId: string; costFils: number; incomplete: boolean }[]; costFils: number }> {
  const book = await bookInUse(ctx)
  const weight = new Set((await itemIndex(ctx)).filter((i) => i.soldBy === 'weight').map((i) => i.id))
  const costed = lines.map((line) => {
    const usable = usableQuantities(book, {
      menuItemId: line.menuItemId,
      qty: line.qty,
      byWeight: line.menuItemId !== null && weight.has(line.menuItemId),
      options: line.options,
    })
    const priced = price(book, usable ?? new Map(), book.unit)
    return { lineId: line.lineId, costFils: microToFils(priced.totalMicro), incomplete: priced.incomplete }
  })
  return { lines: costed, costFils: costed.reduce((s, l) => s + l.costFils, 0) }
}

const VERSIONS_SHOWN = 20

async function versionsOf(
  ctx: Ctx,
  kind: RecipeKind,
  id: string,
  current: number | undefined,
): Promise<RecipeVersion[]> {
  const today = localDate(ctx.now)
  const rows = await ctx.tx
    .selectFrom('stock.recipeVersion')
    .select(['version', 'effectiveFrom', 'createdAt', 'outputQty', 'scaleBp', 'method', 'lines'])
    .where('kind', '=', kind)
    .where('targetId', '=', id)
    .where(standing)
    .orderBy('version', 'desc')
    .orderBy('id', 'desc')
    .limit(VERSIONS_SHOWN)
    .execute()
  // Of the versions set for one later day, only the last saved will apply.
  const waiting = new Set<string>()
  return rows.map(({ createdAt, lines, ...r }) => {
    const later = r.effectiveFrom !== null && r.effectiveFrom > today && !waiting.has(r.effectiveFrom)
    if (later) waiting.add(r.effectiveFrom as string)
    return {
      ...r,
      savedAt: createdAt,
      lines: lines as unknown as RecipeVersion['lines'],
      status: later ? 'scheduled' : r.version === current ? 'current' : 'old',
    }
  })
}

/** Calls off what was set to start on a later day. */
export async function withdrawRecipe(
  ctx: Ctx,
  kind: RecipeKind,
  id: string,
  effectiveFrom: string,
): Promise<RecipeDetail> {
  await ctx.lock('stock.recipes')
  const waiting = await ctx.tx
    .selectFrom('stock.recipeVersion')
    .select(['outputQty', 'scaleBp', 'method', 'lines'])
    .where('kind', '=', kind)
    .where('targetId', '=', id)
    .where('effectiveFrom', '=', effectiveFrom)
    .where(standing)
    .orderBy('version', 'desc')
    .executeTakeFirst()
  if (!waiting || effectiveFrom <= localDate(ctx.now)) {
    throw invalid('recipe_no_change', 'There is no change waiting for that day')
  }
  const latest = await ctx.tx
    .selectFrom('stock.recipeVersion')
    .select((eb) => eb.fn.max('version').as('version'))
    .where('kind', '=', kind)
    .where('targetId', '=', id)
    .executeTakeFirst()
  await ctx.tx
    .insertInto('stock.recipeVersion')
    .values({
      ...waiting,
      lines: json(waiting.lines),
      id: ctx.newId(),
      companyId: ctx.companyId,
      kind,
      targetId: id,
      version: (latest?.version ?? 0) + 1,
      effectiveFrom,
      withdrawn: true,
    })
    .execute()
  await recipesChanged(ctx)
  await ctx.audit('stock.recipe_withdrawn', {
    entity: 'recipe',
    entityId: id,
    details: { kind, effectiveFrom },
  })
  await ctx.live('stock', { branchId: null })
  return getRecipe(ctx, kind, id)
}

export async function getRecipe(ctx: Ctx, kind: RecipeKind, id: string): Promise<RecipeDetail> {
  const book = await loadBook(ctx)
  const recipe = book.recipes.get(`${kind}:${id}`)
  const versions = await versionsOf(ctx, kind, id, recipe?.version)
  const withCost = ctx.can('stock.view_cost')
  const lines = recipe ? [...recipe.lines] : []
  const added = lines.filter((l) => l.mode === 'add')
  const priced = price(book, new Map(added.map((l) => [l.ingredientId, l.qty])), book.unit)
  return {
    versions,
    version: recipe?.version ?? 0,
    outputQty: recipe?.outputQty ?? (kind === 'prep' ? 1_000_000 : 1_000),
    scaleBp: recipe?.scaleBp ?? 10_000,
    method: recipe?.method ?? null,
    lines,
    shares: priced.shares.map((s) => ({
      ingredientId: s.ingredientId,
      qty: s.qty,
      grossQty: s.grossQty,
      costMicro: withCost && !s.missing ? s.costMicro : null,
    })),
    costFils: withCost && recipe ? microToFils(priced.totalMicro) : null,
    incomplete: priced.incomplete,
    allergens: allergensIn(book, lines),
  }
}

export async function saveRecipe(
  ctx: Ctx,
  kind: RecipeKind,
  id: string,
  input: ReturnType<typeof RecipeInput.parse>,
): Promise<RecipeDetail> {
  await ctx.lock('stock.recipes')
  if (kind === 'item') await assertUnlocked(ctx, id)
  const book = await loadBook(ctx)
  for (const line of input.lines) {
    if (!book.ingredients.has(line.ingredientId)) throw notFound('Ingredient')
    if (line.mode === 'add' && line.qty === 0) throw invalid('recipe_qty', 'Say how much goes in')
  }
  if (
    new Set(input.lines.map((l) => `${l.ingredientId}:${l.mode}:${l.channels.join()}`)).size !==
    input.lines.length
  ) {
    throw invalid('recipe_twice', 'An ingredient is listed twice')
  }
  if (kind === 'prep') {
    if (book.ingredients.get(id)?.kind !== 'prepared') throw notFound('Prepared item')
    const next: Book = {
      ingredient: book.ingredient,
      recipe: (k, target) => (k === 'prep' && target === id ? input : book.recipe(k, target)),
    }
    try {
      unitCosts(next, () => 0)(id)
    } catch (error) {
      if (error instanceof RangeError) throw invalid('recipe_loop', 'A prepared item cannot contain itself')
      throw error
    }
  } else if (
    !(await itemIndex(ctx)).some((i) => (kind === 'item' ? i.id === id : i.options.some((o) => o.id === id)))
  ) {
    throw notFound('Menu item')
  }
  const today = localDate(ctx.now)
  const effectiveFrom = input.effectiveFrom ?? today
  if (effectiveFrom < today) throw invalid('recipe_past', 'A recipe cannot be changed for days gone by')
  // Numbered after every version there is, those set for later included.
  const latest = await ctx.tx
    .selectFrom('stock.recipeVersion')
    .select((eb) => eb.fn.max('version').as('version'))
    .where('kind', '=', kind)
    .where('targetId', '=', id)
    .executeTakeFirst()
  const version = (latest?.version ?? 0) + 1
  await ctx.tx
    .insertInto('stock.recipeVersion')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      kind,
      targetId: id,
      version,
      outputQty: input.outputQty,
      scaleBp: input.scaleBp,
      method: input.method ?? null,
      lines: json(input.lines),
      effectiveFrom,
    })
    .execute()
  await refreshAllSubstituteAllergens(ctx)
  await recipesChanged(ctx)
  // What the health authority approved is the recipe as it was: the dish's own, or of something it is made of.
  if (kind === 'item') await clearHealthyApproval(ctx, [id])
  if (kind === 'prep') await clearHealthyApproval(ctx, await dishesMadeWith(ctx, id))
  await ctx.audit('stock.recipe_saved', {
    entity: 'recipe',
    entityId: id,
    details: { kind, version, effectiveFrom },
  })
  await ctx.live('stock', { branchId: null })
  return getRecipe(ctx, kind, id)
}

export async function previewCosting(ctx: Ctx, method: CostingMethodInput) {
  const before = await dishCosts(ctx)
  const after = new Map((await dishCosts(ctx, method)).map((d) => [d.menuItemId, d.costFils]))
  return before
    .filter((d) => d.hasRecipe)
    .map((d) => ({
      menuItemId: d.menuItemId,
      name: d.name,
      nameAr: d.nameAr,
      beforeFils: d.costFils,
      afterFils: after.get(d.menuItemId) ?? d.costFils,
    }))
    .sort((a, b) => Math.abs(b.afterFils - b.beforeFils) - Math.abs(a.afterFils - a.beforeFils))
}

export async function saveCosting(ctx: Ctx, input: CostingSettings): Promise<CostingSettings> {
  await ctx.saveSetting(SETTINGS_KEY, input, null)
  await ctx.audit('stock.costing_changed', { details: { ...input.method } })
  await ctx.live('stock', { branchId: null })
  return input
}

/** Tells the owner which dishes a new bill made clearly more expensive, or pushed past the target. */
export async function alertPriceRises(ctx: Ctx, before: readonly DishCost[], billId: string): Promise<void> {
  const { alertRiseBp, targetCostBp } = await costingSettings(ctx)
  const old = new Map(before.map((d) => [d.menuItemId, d]))
  for (const dish of await dishCosts(ctx)) {
    const was = old.get(dish.menuItemId)
    if (!was?.hasRecipe || was.incomplete || was.costFils <= 0) continue
    const rose = (dish.costFils - was.costFils) * 10_000 > was.costFils * alertRiseBp
    const crossed = (was.costBp ?? 0) <= targetCostBp && (dish.costBp ?? 0) > targetCostBp
    if (!rose && !crossed) continue
    await ctx.notify({
      kind: 'stock.dish_cost_up',
      severity: 'warning',
      branchId: null,
      params: {
        name: dish.name,
        nameAr: dish.nameAr ?? dish.name,
        before: formatAed(was.costFils),
        after: formatAed(dish.costFils),
      },
      link: `/stock/recipes?dish=${dish.menuItemId}`,
      permission: 'stock.view_cost',
      dedupeKey: `stock.dish_cost_up:${billId}:${dish.menuItemId}`,
    })
  }
}

const dishesMadeWith = async (ctx: Ctx, ingredientId: string) =>
  [...(await ingredientsOfDishes(ctx))].flatMap(([dish, found]) => (found.has(ingredientId) ? [dish] : []))

/**
 * Every ingredient each dish with a recipe can ever have contained: every version of its recipe, of its extras
 * and of what is prepared for it, and every stand-in the kitchen has used. A recall leaves out only what this
 * rules out, so it looks back rather than at today. A dish that is not in the map has no recipe.
 */
export async function ingredientsOfDishes(ctx: Ctx): Promise<Map<string, ReadonlySet<string>>> {
  const versions = await ctx.tx
    .selectFrom('stock.recipeVersion')
    .select(['kind', 'targetId', 'lines'])
    .execute()
  const lines = new Map<string, Set<string>>()
  for (const version of versions) {
    const key = `${version.kind}:${version.targetId}`
    const found = lines.get(key) ?? new Set<string>()
    for (const line of version.lines as RecipeInput['lines']) {
      if (line.mode !== 'remove') found.add(line.ingredientId)
    }
    lines.set(key, found)
  }
  const standIns = await ctx.tx
    .selectFrom('stock.substitution as s')
    .innerJoin('stock.substitute as r', 'r.id', 's.substituteRuleId')
    .select(['r.ingredientId', 'r.substituteId'])
    .execute()
  const prepared = new Set(
    (await ctx.tx.selectFrom('stock.ingredient').select('id').where('kind', '=', 'prepared').execute()).map(
      (i) => i.id,
    ),
  )
  // A set grows while it is walked, so what is inside a prepared ingredient is reached as well.
  const open = (found: Set<string>) => {
    for (const id of found) {
      if (prepared.has(id)) for (const inner of lines.get(`prep:${id}`) ?? []) found.add(inner)
      for (const s of standIns) if (s.ingredientId === id) found.add(s.substituteId)
    }
    return found
  }
  const result = new Map<string, ReadonlySet<string>>()
  for (const item of await itemIndex(ctx)) {
    const base = lines.get(`item:${item.id}`)
    if (!base) continue
    const extras = item.options.flatMap((o) => [...(lines.get(`option:${o.id}`) ?? [])])
    result.set(item.id, open(new Set([...base, ...extras])))
  }
  return result
}
