import {
  type Ingredient,
  type IngredientDetail,
  IngredientInput,
  type LevelInput,
  type Place,
  type StockImportRow,
  type StockRow,
} from '@mubinflow/contracts'
import { addDays, baseUnitOf, costOf, localDate, microToFils, toMilli, unitCostFrom } from '@mubinflow/core'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { itemIndex } from '../../catalog/index.ts'
import { blockedStock } from '../../compliance/index.ts'
import { fromStock, usableQuantities } from '../domain/recipes.ts'
import { suggestedLevel } from '../domain/stock.ts'
import { assertMayMark, assertRoom, assertStorable } from './apart.ts'
import { type LoadedBook, loadBook } from './book.ts'
import { consignedHere } from './consigned.ts'
import { mergedInto } from './merged.ts'
import { announceLow, defaultPlace, lockStock, onHand, post, today, usable } from './movements.ts'
import { recordPrice } from './sales.ts'
import { refreshAllSubstituteAllergens } from './substitutes.ts'

/** Every ingredient, or the ones named, with their purchase units. */
export async function ingredientIndex(ctx: Ctx, ids?: readonly string[]): Promise<Ingredient[]> {
  let query = ctx.tx.selectFrom('stock.ingredient').selectAll().orderBy('name')
  if (ids) {
    if (ids.length === 0) return []
    query = query.where('id', 'in', [...ids])
  }
  const rows = await query.execute()
  const packs = await ctx.tx
    .selectFrom('stock.pack')
    .select(['id', 'ingredientId', 'name', 'qty'])
    .orderBy('position')
    .execute()
  const packsOf = Map.groupBy(packs, (p) => p.ingredientId)
  return rows.map((r) => ({
    ...(r as unknown as Ingredient),
    packs: (packsOf.get(r.id) ?? []).map(({ id, name, qty }) => ({ id, name, qty })),
  }))
}

export async function saveIngredient(ctx: Ctx, id: string, input: IngredientInput): Promise<Ingredient> {
  const { bottleFullG: full, bottleTareG: tare } = input
  if (full != null || tare != null) {
    if (full == null || tare == null || full <= tare) {
      throw invalid('bottle_weights', 'Give both weights, the full one above the empty one')
    }
  }
  const { packs, ...data } = IngredientInput.parse(input)
  await ctx.lock('stock.ingredients')
  const old = await ctx.tx
    .selectFrom('stock.ingredient')
    .select(['baseUnit', 'kind'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (old && old.baseUnit !== data.baseUnit) {
    const used = await ctx.tx
      .selectFrom('stock.movement')
      .select('id')
      .where('ingredientId', '=', id)
      .limit(1)
      .executeTakeFirst()
    if (used) throw conflict('unit_in_use', 'The unit cannot change once there is stock history')
  }
  const same = await ctx.tx
    .selectFrom('stock.ingredient')
    .select('name')
    .where((eb) => eb(eb.fn('lower', ['name']), '=', data.name.toLowerCase()))
    .where('status', '=', 'active')
    .where('id', '!=', id)
    .executeTakeFirst()
  if (same && data.status === 'active')
    throw conflict('ingredient_exists', 'There is already an ingredient with this name')
  const values = {
    ...data,
    nameAr: data.nameAr || null,
    stocked: data.kind === 'prepared' && data.stocked,
    densityMgPerMl: data.densityMgPerMl ?? null,
    shelfLifeDays: data.shelfLifeDays ?? null,
    bottleQty: data.bottleQty ?? null,
    bottleFullG: data.bottleFullG ?? null,
    bottleTareG: data.bottleTareG ?? null,
    plasticItem: data.plasticItem ?? null,
    thicknessMicrons: data.thicknessMicrons ?? null,
  }
  await ctx.tx
    .insertInto('stock.ingredient')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
  const keep = packs.map((p) => p.id ?? ctx.newId())
  await ctx.tx
    .deleteFrom('stock.pack')
    .where('ingredientId', '=', id)
    .$if(keep.length > 0, (q) => q.where('id', 'not in', keep))
    .execute()
  for (const [position, pack] of packs.entries()) {
    const row = { name: pack.name, qty: pack.qty, position }
    await ctx.tx
      .insertInto('stock.pack')
      .values({ id: keep[position] ?? ctx.newId(), companyId: ctx.companyId, ingredientId: id, ...row })
      .onConflict((c) => c.column('id').doUpdateSet(row))
      .execute()
  }
  await ctx.audit('stock.ingredient_saved', {
    entity: 'ingredient',
    entityId: id,
    details: { name: data.name },
  })
  // Its allergens may be on dishes that are using it as a stand-in.
  await refreshAllSubstituteAllergens(ctx)
  await ctx.live('stock', { branchId: null })
  const [saved] = await ingredientIndex(ctx, [id])
  if (!saved) throw notFound('Ingredient')
  return saved
}

/** What the branch has of each ingredient, with level, cost and anything that needs attention. */
export async function stockList(ctx: Ctx, ids?: readonly string[]): Promise<StockRow[]> {
  // A joined ingredient lives on under its keeper. It is listed only when somebody asks for it by name.
  const joined = ids ? new Map<string, string>() : await mergedInto(ctx)
  const ingredients = (await ingredientIndex(ctx, ids)).filter((i) => !joined.has(i.id))
  if (ingredients.length === 0) return []
  const levels = await ctx.tx
    .selectFrom('stock.level as l')
    .leftJoin('stock.batch as b', 'b.id', 'l.batchId')
    .select(['l.ingredientId', 'l.batchId', 'l.qty', 'b.expiresOn'])
    .where('l.branchId', '=', ctx.branch)
    .execute()
  const blocked = await blockedStock(ctx)
  const levelsOf = Map.groupBy(levels, (l) => l.ingredientId)
  const settings = new Map(
    (
      await ctx.tx
        .selectFrom('stock.branchIngredient')
        .select(['ingredientId', 'reorderQty', 'placeId', 'leadDays'])
        .where('branchId', '=', ctx.branch)
        .execute()
    ).map((s) => [s.ingredientId, s]),
  )
  // Asked ingredient by ingredient, through the index: there are far more movements than ingredients.
  const stocked = new Set(
    (
      await ctx.tx
        .selectFrom('stock.ingredient as i')
        .select('i.id')
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('stock.movement as m')
              .select('m.id')
              .whereRef('m.ingredientId', '=', 'i.id')
              .where('m.branchId', '=', ctx.branch)
              .where('m.kind', 'in', ['opening', 'receipt', 'count', 'transfer_in', 'production_in']),
          ),
        )
        .execute()
    ).map((r) => r.id),
  )
  const book = ctx.can('stock.view_cost') ? await loadBook(ctx) : null
  return ingredients.map((i) => {
    const rows = levelsOf.get(i.id) ?? []
    const onHandQty = rows.reduce((s, r) => s + r.qty, 0)
    const blockedQty = rows.reduce((s, r) => s + (r.batchId && blocked.has(r.batchId) ? r.qty : 0), 0)
    const usableQty = onHandQty - blockedQty
    const own = settings.get(i.id)
    const reorderQty = own?.reorderQty ?? null
    const unit = book?.unit(i.id)
    const unitCostMicro = unit && unit.missing.length === 0 ? unit.cost : null
    return {
      ...i,
      onHandQty,
      blockedQty,
      reorderQty,
      placeId: own?.placeId ?? null,
      leadDays: own?.leadDays ?? 2,
      toFix: usableQty < 0 && stocked.has(i.id),
      low: reorderQty !== null && usableQty < reorderQty,
      nextExpiry: rows.flatMap((r) => (r.qty > 0 && r.expiresOn ? [r.expiresOn] : [])).sort()[0] ?? null,
      unitCostMicro,
      valueFils: unitCostMicro === null ? null : microToFils(costOf(Math.max(0, onHandQty), unitCostMicro)),
    }
  })
}

/**
 * What the shelves of the branch are worth at the prices dishes are costed with. Something sold before its delivery was
 * entered counts against the rest, so that the cost of that sale stays a cost.
 */
export async function stockWorth(ctx: Ctx): Promise<number> {
  const levels = await ctx.tx
    .selectFrom('stock.level')
    .select((eb) => ['ingredientId', eb.fn.sum<string>('qty').as('qty')])
    .where('branchId', '=', ctx.branch)
    .groupBy('ingredientId')
    .execute()
  if (levels.length === 0) return 0
  const book = await loadBook(ctx)
  // Less what is still a supplier's. What of theirs was used and not yet billed counts against the value, as in the
  // books, where its cost has gone out and its bill has not come in.
  const theirs = await consignedHere(ctx)
  return levels.reduce((sum, { ingredientId, qty }) => {
    const unit = book.unit(ingredientId)
    const own = Number(qty) - (theirs.get(ingredientId) ?? 0)
    return (
      sum + (unit.missing.length === 0 ? Math.sign(own) * microToFils(costOf(Math.abs(own), unit.cost)) : 0)
    )
  }, 0)
}

/**
 * What of suppliers' consigned goods has been used and is not billed yet, at the cost stockWorth counts it against the
 * shelves. The books carry the bill that is still to come instead.
 */
export async function consignedUsedWorth(ctx: Ctx): Promise<number> {
  const theirs = await consignedHere(ctx)
  if (theirs.size === 0) return 0
  const book = await loadBook(ctx)
  let fils = 0
  for (const [ingredientId, qty] of theirs) {
    const unit = book.unit(ingredientId)
    if (unit.missing.length > 0) continue
    const used = Math.min(qty, Math.max(0, qty - (await onHand(ctx, ingredientId))))
    fils += microToFils(costOf(used, unit.cost))
  }
  return fils
}

const NAMED = 5

/**
 * Once each morning, when there is still time to order: one message for the branch with everything under its level.
 * Names the ones that have run out first, then the ones furthest under.
 */
export async function alertLow(ctx: Ctx): Promise<void> {
  const low = (await stockList(ctx)).filter((s) => s.status === 'active' && s.low)
  if (low.length === 0) return
  const left = (s: StockRow) => Math.max(0, s.onHandQty - s.blockedQty) / (s.reorderQty || 1)
  low.sort((a, b) => left(a) - left(b) || a.name.localeCompare(b.name))
  const more = low.length > NAMED ? ` +${low.length - NAMED}` : ''
  const first = low.slice(0, NAMED)
  await ctx.notify({
    kind: 'stock.low_list',
    severity: 'warning',
    params: {
      count: low.length,
      names: first.map((s) => s.name).join(', ') + more,
      namesAr: first.map((s) => s.nameAr ?? s.name).join('، ') + more,
    },
    link: '/stock?show=low',
    // Ingredient names are nothing private: an email may list them.
    away: {
      en: first.map((s) => s.name).join(', ') + more,
      ar: first.map((s) => s.nameAr ?? s.name).join('، ') + more,
    },
    permission: 'stock.manage',
    dedupeKey: `stock.low_list:${ctx.branch}:${localDate(ctx.now)}`,
  })
}

/** Menu items whose own recipe leads to this ingredient. */
function dishesUsing(book: LoadedBook, ingredientId: string): string[] {
  const out: string[] = []
  for (const key of book.recipes.keys()) {
    const [kind, id = ''] = key.split(':')
    if (kind !== 'item') continue
    const usable = usableQuantities(book, { menuItemId: id, qty: 1_000, options: [] })
    if (!usable) continue
    const all = new Set([...usable.keys(), ...fromStock(book, usable).keys()])
    if (all.has(ingredientId)) out.push(id)
  }
  return out
}

/** Use of each ingredient in this branch over the last four weeks, and over how many days that was seen. */
export async function recentUse(ctx: Ctx): Promise<Map<string, { qty: number; days: number }>> {
  const day = await today(ctx)
  const rows = await ctx.tx
    .selectFrom('stock.movement')
    .select((eb) => [
      'ingredientId',
      eb.fn.sum<string>('qty').as('qty'),
      eb.fn.min<string>('businessDay').as('first'),
    ])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>', addDays(day, -28))
    .where('kind', 'in', ['sale', 'sale_reversed', 'production_out', 'waste', 'staff_meal'])
    .groupBy('ingredientId')
    .execute()
  return new Map(
    rows.map((r) => [
      r.ingredientId,
      {
        qty: Math.max(0, -Number(r.qty)),
        days: Math.min(28, (Date.parse(day) - Date.parse(r.first)) / 86_400_000 + 1),
      },
    ]),
  )
}

/** What each ingredient was used, day by day, since a day: sold, prepared from, wasted and eaten by staff. */
export async function dailyUse(
  ctx: Ctx,
  since: string,
): Promise<Map<string, { firstUsed: string; usedOn: Map<string, number> }>> {
  const rows = await ctx.tx
    .selectFrom('stock.movement')
    .select((eb) => ['ingredientId', 'businessDay', eb.fn.sum<string>('qty').as('qty')])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '>=', since)
    .where('kind', 'in', ['sale', 'sale_reversed', 'production_out', 'waste', 'staff_meal'])
    .groupBy(['ingredientId', 'businessDay'])
    .orderBy('businessDay')
    .execute()
  const merged = await mergedInto(ctx)
  const out = new Map<string, { firstUsed: string; usedOn: Map<string, number> }>()
  for (const r of rows) {
    const id = merged.get(r.ingredientId) ?? r.ingredientId
    const use = out.get(id) ?? { firstUsed: r.businessDay, usedOn: new Map<string, number>() }
    use.usedOn.set(r.businessDay, (use.usedOn.get(r.businessDay) ?? 0) - Number(r.qty))
    out.set(id, use)
  }
  return out
}

export async function ingredientDetail(ctx: Ctx, id: string): Promise<IngredientDetail> {
  const [row] = await stockList(ctx, [id])
  if (!row) throw notFound('Ingredient')
  const places = await ctx.tx
    .selectFrom('stock.level')
    .select((eb) => ['placeId', eb.fn.sum<string>('qty').as('qty')])
    .where('branchId', '=', ctx.branch)
    .where('ingredientId', '=', id)
    .groupBy('placeId')
    .execute()
  const blocked = await blockedStock(ctx)
  const batches = await ctx.tx
    .selectFrom('stock.level as l')
    .innerJoin('stock.batch as b', 'b.id', 'l.batchId')
    .select((eb) => ['b.id', 'b.code', 'b.expiresOn', eb.fn.sum<string>('l.qty').as('qty')])
    .where('l.branchId', '=', ctx.branch)
    .where('l.ingredientId', '=', id)
    .groupBy(['b.id', 'b.code', 'b.expiresOn'])
    .having((eb) => eb(eb.fn.sum('l.qty'), '>', 0))
    .orderBy('b.expiresOn')
    .execute()
  const movements = await ctx.tx
    .selectFrom('stock.movement')
    .select(['id', 'at', 'kind', 'qty', 'placeId', 'note'])
    .where('branchId', '=', ctx.branch)
    .where('ingredientId', '=', id)
    .orderBy('at', 'desc')
    .orderBy('id', 'desc')
    .limit(40)
    .execute()
  const prices = ctx.can('stock.view_cost')
    ? await ctx.tx
        .selectFrom('stock.priceNet')
        .select(['id', 'date', 'netFils', 'qty', 'supplierName', 'source'])
        .$narrowType<{ id: string; date: string; netFils: number; qty: number }>()
        .where('ingredientId', '=', id)
        .orderBy('date', 'desc')
        .orderBy('createdAt', 'desc')
        .limit(40)
        .execute()
    : []
  const book = await loadBook(ctx)
  const uses = new Set(dishesUsing(book, id))
  const items = uses.size ? await itemIndex(ctx) : []
  const use = (await recentUse(ctx)).get(id)
  return {
    ingredient: row,
    places: places.map((p) => ({ placeId: p.placeId, qty: Number(p.qty) })),
    batches: batches.map((b) => ({ ...b, qty: Number(b.qty), blocked: blocked.has(b.id) })),
    movements: movements as IngredientDetail['movements'],
    prices: prices.map((p) => ({
      id: p.id,
      date: p.date,
      unitCostMicro: unitCostFrom(p.netFils, p.qty),
      supplierName: p.supplierName,
      source: p.source as 'bill' | 'opening',
    })),
    usedIn: items
      .filter((i) => uses.has(i.id))
      .map((i) => ({ menuItemId: i.id, name: i.name, nameAr: i.nameAr })),
    dailyUseQty: use ? Math.round(use.qty / use.days) : 0,
    suggestedReorderQty: use ? suggestedLevel(use.qty, use.days, row.leadDays) : 0,
  }
}

export async function saveLevel(ctx: Ctx, ingredientId: string, input: z.output<typeof LevelInput>) {
  const [ingredient] = await ingredientIndex(ctx, [ingredientId])
  if (!ingredient) throw notFound('Ingredient')
  if (input.placeId) {
    await requirePlace(ctx, input.placeId)
    await assertRoom(ctx, ingredientId, input.placeId)
  }
  await ctx.lock(`stock:${ctx.branch}:${ingredientId}`)
  const old = await ctx.tx
    .selectFrom('stock.branchIngredient')
    .select(['reorderQty', 'placeId'])
    .where('branchId', '=', ctx.branch)
    .where('ingredientId', '=', ingredientId)
    .executeTakeFirst()
  const values = {
    reorderQty: input.reorderQty,
    placeId: input.placeId === undefined ? (old?.placeId ?? null) : input.placeId,
    leadDays: input.leadDays,
  }
  await ctx.tx
    .insertInto('stock.branchIngredient')
    .values({
      // The same on the venue and in the cloud, so that the two do not make two rows for one thing.
      id: sql<string>`platform.stable_id('stock.branch_ingredient', ${ctx.branch}::text, ${ingredientId}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      ingredientId,
      ...values,
    })
    .onConflict((c) => c.columns(['branchId', 'ingredientId']).doUpdateSet(values))
    .execute()
  // Raising the level above what is there is a crossing too.
  const { qty: now } = await usable(ctx, ingredientId, await blockedStock(ctx))
  const was = old?.reorderQty ?? null
  if (input.reorderQty !== null && now < input.reorderQty && (was === null || now >= was)) {
    await announceLow(ctx, [{ ingredientId, now, reorderQty: input.reorderQty }])
  }
  await ctx.audit('stock.level_saved', { entity: 'ingredient', entityId: ingredientId, details: values })
  await ctx.live('stock')
  return { ok: true as const }
}

export async function listPlaces(ctx: Ctx): Promise<Place[]> {
  await defaultPlace(ctx)
  return ctx.tx
    .selectFrom('stock.place')
    .select(['id', 'name', 'nameAr', 'keeps'])
    .where('branchId', '=', ctx.branch)
    .orderBy('position')
    .orderBy('createdAt')
    .execute()
}

export async function requirePlace(ctx: Ctx, id: string): Promise<void> {
  const place = await ctx.tx
    .selectFrom('stock.place')
    .select('id')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!place) throw notFound('Storage place')
}

export async function savePlace(
  ctx: Ctx,
  id: string,
  input: { name: string; nameAr?: string | null | undefined; keeps?: 'any' | 'pork' | 'alcohol' | undefined },
) {
  await defaultPlace(ctx)
  if (input.keeps) await assertMayMark(ctx, id, input.keeps)
  const values = {
    name: input.name,
    nameAr: input.nameAr || null,
    ...(input.keeps ? { keeps: input.keeps } : {}),
  }
  const row = await ctx.tx
    .insertInto('stock.place')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values).where('stock.place.branchId', '=', ctx.branch))
    .returning(['id', 'name', 'nameAr', 'keeps'])
    .executeTakeFirst()
  if (!row) throw notFound('Storage place')
  await ctx.live('stock')
  return row
}

export interface ImportedIngredient {
  id: string
  /** As it was, when the row changed one that existed. */
  before: Ingredient | null
  levelBefore: number | null
  /** The opening stock the row put in, if it did. */
  opened: { sourceId: string; qty: number; netFils: number } | null
}

/**
 * Takes opening stock out again, with its value, unless anything has moved the stock since: then the figure is no
 * longer only what the file said. Says whether it did.
 */
export async function takeBackOpening(
  ctx: Ctx,
  ingredientId: string,
  opened: NonNullable<ImportedIngredient['opened']>,
): Promise<boolean> {
  await lockStock(ctx, [ingredientId])
  const since = await ctx.tx
    .selectFrom('stock.movement')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('ingredientId', '=', ingredientId)
    .where('sourceId', '!=', opened.sourceId)
    // An earlier import that was taken back left nothing behind.
    .where('kind', '!=', 'opening')
    .limit(1)
    .executeTakeFirst()
  if (since) return false
  const day = await today(ctx)
  const sourceId = ctx.newId()
  await post(
    ctx,
    [{ ingredientId, qty: -opened.qty, kind: 'opening', sourceId, valueMicro: -opened.netFils * 10_000 }],
    day,
  )
  if (opened.netFils > 0) {
    await ctx.emit('stock.value_changed', {
      sourceId,
      kind: 'opening',
      valueFils: -opened.netFils,
      businessDay: day,
    })
  }
  return true
}

/** Whether any dish or preparation is made with it. */
export async function usedInRecipes(ctx: Ctx, ingredientId: string): Promise<boolean> {
  const book = await loadBook(ctx)
  return [...book.recipes.values()].some((r) => r.lines.some((l) => l.ingredientId === ingredientId))
}

/** Rows from a spreadsheet. Names that exist are updated; opening stock is only taken once. */
export async function importRows(
  ctx: Ctx,
  rows: z.output<typeof StockImportRow>[],
  /** Told of every ingredient written, for the caller that wants to take the import back. */
  written?: (ingredient: ImportedIngredient) => Promise<void>,
) {
  const existing = new Map(
    (await ingredientIndex(ctx)).filter((i) => i.status === 'active').map((i) => [i.name.toLowerCase(), i]),
  )
  const result = { created: 0, updated: 0, opened: 0 }
  const day = await today(ctx)
  for (const row of rows) {
    const found = existing.get(row.name.toLowerCase())
    if (found && found.baseUnit !== baseUnitOf(row.unit)) {
      throw invalid('import_unit', `${row.name}: the unit does not match the ingredient`, { name: row.name })
    }
    const id = found?.id ?? ctx.newId()
    const saved = await saveIngredient(ctx, id, {
      ...(found ?? {}),
      name: row.name,
      nameAr: row.nameAr || found?.nameAr || null,
      category: found && row.category === 'other' ? found.category : row.category,
      baseUnit: baseUnitOf(row.unit),
      ...(row.usablePercent ? { usableBp: Math.round(row.usablePercent * 100) } : {}),
    })
    existing.set(row.name.toLowerCase(), saved)
    result[found ? 'updated' : 'created'] += 1
    const about: ImportedIngredient = { id, before: found ?? null, levelBefore: null, opened: null }
    if (written) {
      const level = await ctx.tx
        .selectFrom('stock.branchIngredient')
        .select('reorderQty')
        .where('branchId', '=', ctx.branch)
        .where('ingredientId', '=', id)
        .executeTakeFirst()
      about.levelBefore = level?.reorderQty ?? null
    }
    if (row.reorderLevel !== null && row.reorderLevel !== undefined) {
      await saveLevel(ctx, id, { reorderQty: toMilli(row.reorderLevel, row.unit), leadDays: 2 })
    }
    const qty = row.openingQty ? toMilli(row.openingQty, row.unit) : 0
    if (qty <= 0) {
      await written?.(about)
      continue
    }
    const opened = await ctx.tx
      .selectFrom('stock.movement')
      .select((eb) => eb.fn.sum<string | null>('qty').as('qty'))
      .where('branchId', '=', ctx.branch)
      .where('ingredientId', '=', id)
      .where('kind', '=', 'opening')
      .executeTakeFirst()
    // Opening stock that was taken back adds up to nothing, and can be put in again.
    if (Number(opened?.qty ?? 0) !== 0) {
      await written?.(about)
      continue
    }
    // Price of one unit, turned into the price of the opening quantity.
    const unitFils = Math.round((row.openingPrice ?? 0) * 100_000)
    const netFils = Math.round((unitFils * qty) / toMilli(1, row.unit) / 1_000)
    const sourceId = ctx.newId()
    await assertStorable(ctx, [id])
    await post(ctx, [{ ingredientId: id, qty, kind: 'opening', sourceId, valueMicro: netFils * 10_000 }], day)
    if (netFils > 0) {
      await recordPrice(ctx, {
        ingredientId: id,
        qty,
        netFils,
        date: day,
        source: 'opening',
        sourceId,
        lineKey: '',
        supplierId: null,
        supplierName: null,
      })
      await ctx.emit('stock.value_changed', {
        sourceId,
        kind: 'opening',
        valueFils: netFils,
        businessDay: day,
      })
    }
    result.opened += 1
    await written?.({ ...about, opened: { sourceId, qty, netFils } })
  }
  await ctx.audit('stock.imported', { details: result })
  return result
}
