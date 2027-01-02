import type { Decisions, RecipeInput, RecipeKind, RecipeLine } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { branchesRunHere, runsCompanyWork } from '../../../platform/responsibility.ts'
import { itemIndex } from '../../catalog/index.ts'
import { inForce } from './book.ts'
import { ingredientIndex, saveIngredient } from './ingredients.ts'
import { post } from './movements.ts'
import { saveRecipe } from './recipes.ts'

const recipeKey = (kind: string, targetId: string, version: number) => `recipe:${kind}:${targetId}:${version}`

const decided = async (ctx: Ctx) =>
  new Set((await ctx.tx.selectFrom('stock.decision').select('key').execute()).map((d) => d.key))

const remember = (ctx: Ctx, key: string) =>
  ctx.tx
    .insertInto('stock.decision')
    .values({
      id: sql<string>`platform.stable_id('stock.decision', ${ctx.companyId}::text, ${key}::text)`,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      key,
      byName: ctx.actor.name,
    })
    .onConflict((c) => c.doNothing())
    .execute()

interface Version {
  id: string
  outputQty: number
  scaleBp: number
  method: string | null
  lines: unknown
  createdAt: string
}
const content = (v: Version) => JSON.stringify([v.outputQty, v.scaleBp, v.method, v.lines])

/**
 * Two servers that were apart can each save "version 3" of a recipe. One of them is in use; the other is still there,
 * and the owner has not been asked. Nothing else gives two different recipes the same number.
 */
async function recipeClashes(ctx: Ctx) {
  const { rows } = await sql<{ kind: RecipeKind; targetId: string; version: number }>`
    select kind, target_id, version from stock.recipe_version group by kind, target_id, version
    having count(distinct (output_qty, scale_bp, method, lines)) > 1`.execute(ctx.tx)
  const done = await decided(ctx)
  const open = []
  for (const row of rows.filter((r) => !done.has(recipeKey(r.kind, r.targetId, r.version)))) {
    const versions = await ctx.tx
      .selectFrom('stock.recipeVersion')
      .select(['id', 'version', 'outputQty', 'scaleBp', 'method', 'lines', 'createdAt'])
      .where('kind', '=', row.kind)
      .where('targetId', '=', row.targetId)
      .where(inForce(ctx))
      .orderBy('effectiveFrom', (order) => order.desc().nullsLast())
      .orderBy('version', 'desc')
      .orderBy('id', 'desc')
      .execute()
    const inUse = versions[0]
    const other = versions.find((v) => v.version === row.version && inUse && content(v) !== content(inUse))
    if (inUse && other) open.push({ ...row, inUse, other })
  }
  return open
}

const FIELDS = ['name', 'nameAr', 'category', 'usableBp', 'allergens', 'storage', 'status'] as const

/** A row as the database wrote it down when it was set aside. */
const sideOf = (row: Record<string, unknown>) => ({
  name: String(row.name),
  nameAr: (row.name_ar as string | null) ?? null,
  category: row.category as Decisions['ingredients'][number]['inUse']['category'],
  usableBp: Number(row.usable_bp),
  allergens: (row.allergens ?? []) as Decisions['ingredients'][number]['inUse']['allergens'],
  storage: row.storage as Decisions['ingredients'][number]['inUse']['storage'],
  status: row.status as 'active' | 'archived',
})

async function ingredientClashes(ctx: Ctx) {
  const rows = await ctx.tx
    .selectFrom('platform.syncConflict')
    .select(['id', 'rowId', 'kept', 'dropped'])
    .where('tableName', '=', 'stock.ingredient')
    .where('reason', '=', 'both_changed')
    .where('resolvedAt', 'is', null)
    .orderBy('createdAt', 'desc')
    .limit(100)
    .execute()
  return rows.flatMap((r) => {
    if (!r.kept || !r.dropped) return []
    const inUse = sideOf(r.kept as Record<string, unknown>)
    const other = sideOf(r.dropped as Record<string, unknown>)
    // A change to something not shown, such as the shelf life, is not worth a question.
    if (FIELDS.every((f) => JSON.stringify(inUse[f]) === JSON.stringify(other[f]))) return []
    return [{ id: r.id, ingredientId: r.rowId, inUse, other }]
  })
}

async function doubles(ctx: Ctx): Promise<Decisions['doubles']> {
  const active = (await ingredientIndex(ctx)).filter((i) => i.status === 'active')
  const groups = Map.groupBy(active, (i) => `${i.name.trim().toLowerCase()}|${i.baseUnit}|${i.kind}`)
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({ ingredients: g.map((i) => ({ id: i.id, name: i.name, nameAr: i.nameAr ?? null })) }))
}

export async function decisions(ctx: Ctx): Promise<Decisions> {
  const clashes = await recipeClashes(ctx)
  const ingredients = new Map((await ingredientIndex(ctx)).map((i) => [i.id, i]))
  const items = clashes.length ? await itemIndex(ctx) : []
  const named = (kind: RecipeKind, id: string) => {
    if (kind === 'prep') return ingredients.get(id)
    if (kind === 'item') return items.find((i) => i.id === id)
    return items.flatMap((i) => i.options).find((o) => o.id === id)
  }
  const side = (v: Version) => ({
    versionId: v.id,
    savedAt: v.createdAt,
    lines: (v.lines as RecipeLine[]).map((l) => {
      const item = ingredients.get(l.ingredientId)
      return {
        name: item?.name ?? '',
        nameAr: item?.nameAr ?? null,
        baseUnit: item?.baseUnit ?? ('pc' as const),
        qty: l.qty,
        mode: l.mode ?? ('add' as const),
      }
    }),
  })
  return {
    recipes: clashes.map((c) => ({
      kind: c.kind,
      targetId: c.targetId,
      version: c.version,
      name: named(c.kind, c.targetId)?.name ?? '',
      nameAr: named(c.kind, c.targetId)?.nameAr ?? null,
      inUse: side(c.inUse),
      other: side(c.other),
    })),
    ingredients: await ingredientClashes(ctx),
    doubles: await doubles(ctx),
  }
}

export async function decideRecipe(
  ctx: Ctx,
  input: { kind: RecipeKind; targetId: string; version: number; use: 'inUse' | 'other' },
) {
  await ctx.lock('stock.recipes')
  const clash = (await recipeClashes(ctx)).find(
    (c) => c.kind === input.kind && c.targetId === input.targetId && c.version === input.version,
  )
  if (!clash) throw conflict('already_decided', 'This was already decided')
  if (input.use === 'other') {
    const { outputQty, scaleBp, method, lines } = clash.other
    // The set aside recipe is saved again, so that it is the newest and both stay in the history.
    await saveRecipe(ctx, input.kind, input.targetId, {
      outputQty,
      scaleBp,
      method,
      lines,
    } as unknown as ReturnType<typeof RecipeInput.parse>)
  }
  await remember(ctx, recipeKey(input.kind, input.targetId, input.version))
  await ctx.live('stock', { branchId: null })
  return { ok: true as const }
}

export async function decideIngredient(ctx: Ctx, input: { id: string; use: 'inUse' | 'other' }) {
  const clash = (await ingredientClashes(ctx)).find((c) => c.id === input.id)
  if (!clash) throw conflict('already_decided', 'This was already decided')
  if (input.use === 'other') {
    const [now] = await ingredientIndex(ctx, [clash.ingredientId])
    if (!now) throw notFound('Ingredient')
    await saveIngredient(ctx, now.id, { ...now, ...clash.other })
  }
  await ctx.tx
    .updateTable('platform.syncConflict')
    .set({ resolvedAt: ctx.now.toISOString() })
    .where('id', '=', input.id)
    .execute()
  await ctx.audit('stock.ingredient_decided', { entity: 'ingredient', entityId: clash.ingredientId })
  await ctx.live('stock', { branchId: null })
  return { ok: true as const }
}

/**
 * Joins the second ingredient into the first. Its stock moves over in every branch this server runs; a venue with its
 * own server moves its own when the news reaches it. Recipes use the keeper from now on, allergens of both are kept.
 */
export async function join(ctx: Ctx, input: { keepId: string; otherId: string }) {
  await ctx.lock('stock.ingredients')
  const found = await ingredientIndex(ctx, [input.keepId, input.otherId])
  const keep = found.find((i) => i.id === input.keepId)
  const other = found.find((i) => i.id === input.otherId)
  if (!keep || !other) throw notFound('Ingredient')
  if (keep.id === other.id) throw invalid('join_same', 'Choose two different ingredients')
  if (keep.baseUnit !== other.baseUnit || keep.kind !== other.kind) {
    throw invalid('join_unit', 'Only ingredients measured the same way can be joined')
  }
  if (keep.status !== 'active' || other.status !== 'active') {
    throw invalid('join_archived', 'Both ingredients have to be in use')
  }
  await ctx.tx
    .updateTable('stock.ingredient')
    .set({ mergedInto: keep.id, status: 'archived' })
    .where('id', '=', other.id)
    .execute()
  // Nothing that warned about either of the two may be lost.
  const allergens = [...new Set([...keep.allergens, ...other.allergens])]
  await ctx.tx.updateTable('stock.ingredient').set({ allergens }).where('id', '=', keep.id).execute()
  const names = new Set(keep.packs.map((p) => p.name.toLowerCase()))
  const packs = other.packs.filter((p) => !names.has(p.name.toLowerCase()))
  if (packs.length) {
    await ctx.tx
      .insertInto('stock.pack')
      .values(
        packs.map((p, i) => ({
          id: ctx.newId(),
          companyId: ctx.companyId,
          ingredientId: keep.id,
          name: p.name,
          qty: p.qty,
          position: keep.packs.length + i,
        })),
      )
      .execute()
  }
  await useInRecipes(ctx, other.id, keep.id)
  await keepLevels(ctx, other.id, keep.id)
  await moveJoinedStock(ctx)
  await ctx.emit('stock.ingredients_joined', { fromId: other.id, toId: keep.id })
  await ctx.audit('stock.ingredients_joined', {
    entity: 'ingredient',
    entityId: keep.id,
    details: { keep: keep.name, other: other.name },
  })
  await ctx.live('stock', { branchId: null })
  return { ok: true as const }
}

/** A new version of every current recipe that used the old one. Two lines for one thing become one. */
async function useInRecipes(ctx: Ctx, fromId: string, toId: string) {
  await ctx.lock('stock.recipes')
  const current = await ctx.tx
    .selectFrom('stock.recipeVersion')
    .distinctOn(['kind', 'targetId'])
    .select(['kind', 'targetId', 'outputQty', 'scaleBp', 'method', 'lines'])
    .where(inForce(ctx))
    .orderBy('kind')
    .orderBy('targetId')
    .orderBy('effectiveFrom', (order) => order.desc().nullsLast())
    .orderBy('version', 'desc')
    .orderBy('id', 'desc')
    .execute()
  for (const recipe of current) {
    const lines = recipe.lines as unknown as z.output<typeof RecipeInput>['lines']
    if (!lines.some((l) => l.ingredientId === fromId)) continue
    const joined = new Map<string, (typeof lines)[number]>()
    for (const line of lines) {
      const next = { ...line, ingredientId: line.ingredientId === fromId ? toId : line.ingredientId }
      const key = `${next.ingredientId}:${next.mode}:${next.channels.join()}`
      const before = joined.get(key)
      joined.set(key, before ? { ...before, qty: before.qty + next.qty } : next)
    }
    await saveRecipe(ctx, recipe.kind as RecipeKind, recipe.targetId, {
      outputQty: recipe.outputQty,
      scaleBp: recipe.scaleBp,
      method: recipe.method,
      lines: [...joined.values()],
    } as unknown as ReturnType<typeof RecipeInput.parse>)
  }
}

/** A branch that had a level only for the old one keeps it for the keeper. */
async function keepLevels(ctx: Ctx, fromId: string, toId: string) {
  await sql`
    insert into stock.branch_ingredient (id, company_id, branch_id, ingredient_id, reorder_qty, place_id, lead_days)
    select platform.stable_id('stock.branch_ingredient', branch_id::text, ${toId}::text), company_id, branch_id,
           ${toId}::uuid, reorder_qty, place_id, lead_days
    from stock.branch_ingredient where ingredient_id = ${fromId}
    on conflict do nothing`.execute(ctx.tx)
}

/** Moves what is still counted under joined ingredients to their keepers, in the branches this server runs. */
export async function moveJoinedStock(ctx: Ctx): Promise<void> {
  const here = await branchesRunHere(ctx)
  if (here.length === 0) return
  // Before the levels are read: two that found the same stock would both move it.
  await ctx.lock('stock.join')
  const rows = await ctx.tx
    .selectFrom('stock.level as l')
    .innerJoin('stock.ingredient as i', 'i.id', 'l.ingredientId')
    .select(['l.branchId', 'l.placeId', 'l.batchId', 'l.qty', 'l.ingredientId', 'i.mergedInto'])
    .where('i.mergedInto', 'is not', null)
    .where('l.branchId', 'in', here)
    .where('l.qty', '!=', 0)
    .orderBy('l.ingredientId')
    .execute()
  if (rows.length === 0) return
  const values = await ctx.tx
    .selectFrom('stock.movement')
    .select((eb) => [
      'branchId',
      'ingredientId',
      eb.fn.sum<string>('valueMicro').as('value'),
      eb.fn.sum<string>('qty').as('qty'),
    ])
    .where(
      'ingredientId',
      'in',
      rows.map((r) => r.ingredientId),
    )
    .groupBy(['branchId', 'ingredientId'])
    .execute()
  for (const row of rows) {
    const held = values.find((v) => v.branchId === row.branchId && v.ingredientId === row.ingredientId)
    // The value the books carry for it goes along, in proportion.
    const value =
      held && Number(held.qty) !== 0 ? Math.round((Number(held.value) * row.qty) / Number(held.qty)) : 0
    const source = ctx.newId()
    const move = {
      placeId: row.placeId,
      batchId: row.batchId,
      kind: 'join' as const,
      sourceId: source,
    }
    await post(ctx.inBranch(row.branchId), [
      { ...move, ingredientId: row.ingredientId, qty: -row.qty, valueMicro: -value, lineKey: 'out' },
      { ...move, ingredientId: row.mergedInto as string, qty: row.qty, valueMicro: value, lineKey: 'in' },
    ])
  }
}

/** Tells the owner once about each thing that waits for a decision. In the cloud, where it is decided. */
export async function askOwner(ctx: Ctx): Promise<void> {
  if (!(await runsCompanyWork(ctx))) return
  const open = await decisions(ctx)
  const asks = [
    ...open.recipes.map((r) => ({
      key: recipeKey(r.kind, r.targetId, r.version),
      name: r.name,
      nameAr: r.nameAr,
    })),
    ...open.ingredients.map((i) => ({
      key: `ingredient:${i.id}`,
      name: i.inUse.name,
      nameAr: i.inUse.nameAr,
    })),
    ...open.doubles.map((d) => ({
      key: `double:${d.ingredients
        .map((i) => i.id)
        .sort()
        .join()}`,
      name: d.ingredients[0]?.name ?? '',
      nameAr: d.ingredients[0]?.nameAr ?? null,
    })),
  ]
  for (const ask of asks) {
    await ctx.notify({
      kind: 'stock.decide',
      severity: 'warning',
      branchId: null,
      params: { name: ask.name, nameAr: ask.nameAr ?? ask.name },
      link: '/stock/decide',
      permission: 'stock.manage',
      dedupeKey: `stock.decide:${ask.key}`,
    })
  }
}
