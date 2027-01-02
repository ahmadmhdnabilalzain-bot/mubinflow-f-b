import type { Count, CountLine } from '@mubinflow/contracts'
import { costOf, microToFils } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { loadBook } from './book.ts'
import { ingredientIndex, listPlaces, recentUse, requirePlace } from './ingredients.ts'
import { mergedInto } from './merged.ts'
import { defaultPlace, lockStock, type Move, onHand, post, today } from './movements.ts'
import { levelsChanged } from './portions.ts'
import { refuseUnderAge } from './under-age.ts'

const DAILY_ITEMS = 8

async function countsWhere(ctx: Ctx, id?: string): Promise<Count[]> {
  let query = ctx.tx
    .selectFrom('stock.count as c')
    .leftJoin('stock.countLine as l', 'l.countId', 'c.id')
    .select((eb) => [
      'c.id',
      'c.kind',
      'c.status',
      'c.createdAt',
      'c.startedByName as startedBy',
      eb.fn.count<string>('l.id').as('lines'),
      eb.fn.count<string>('l.countedQty').as('counted'),
    ])
    .where('c.branchId', '=', ctx.branch)
    .groupBy('c.id')
    .orderBy('c.createdAt', 'desc')
    .limit(60)
  if (id) query = query.where('c.id', '=', id)
  return (await query.execute()).map((r) => ({
    ...r,
    kind: r.kind as Count['kind'],
    status: r.status as Count['status'],
    lines: Number(r.lines),
    counted: Number(r.counted),
  }))
}
export const listCounts = (ctx: Ctx) => countsWhere(ctx)

async function oneCount(ctx: Ctx, id: string): Promise<Count> {
  const [count] = await countsWhere(ctx, id)
  if (!count) throw notFound('Count')
  return count
}

/** Locks the count, so entering a shelf and approving cannot overlap. */
async function lockCount(ctx: Ctx, id: string): Promise<string> {
  const row = await ctx.tx
    .selectFrom('stock.count')
    .select('status')
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Count')
  return row.status
}

const TONIGHT_ITEMS = 20

/**
 * What to count before service: first what may not last the night (less on the books than a usual day takes, or less
 * than nothing), then what a day's use is worth most. Things nobody uses are left for the full count.
 */
async function mattersTonight(
  ctx: Ctx,
  lines: readonly { ingredientId: string }[],
  held: readonly { ingredientId: string; qty: string }[],
): Promise<ReadonlySet<string>> {
  const onHandOf = new Map<string, number>()
  for (const h of held) onHandOf.set(h.ingredientId, (onHandOf.get(h.ingredientId) ?? 0) + Number(h.qty))
  const use = await recentUse(ctx)
  const book = await loadBook(ctx)
  const rank = [...new Set(lines.map((l) => l.ingredientId))].flatMap((id) => {
    const used = use.get(id)
    const daily = used && used.days > 0 ? used.qty / used.days : 0
    const have = onHandOf.get(id) ?? 0
    if (daily === 0 && have >= 0) return []
    return { id, short: have < daily, worth: costOf(Math.round(daily), book.unit(id).cost) }
  })
  rank.sort((a, b) => Number(b.short) - Number(a.short) || b.worth - a.worth)
  return new Set(rank.slice(0, TONIGHT_ITEMS).map((r) => r.id))
}

export async function startCount(
  ctx: Ctx,
  input: { kind: Count['kind']; placeId?: string | null | undefined },
) {
  await ctx.lock(`stock.count:${ctx.branch}`)
  const open = await ctx.tx
    .selectFrom('stock.count')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .executeTakeFirst()
  if (open) throw conflict('count_open', 'A count is already going on. Continue that one.')
  if (input.kind === 'place') {
    if (!input.placeId) throw invalid('place_needed', 'Choose the place to count')
    await requirePlace(ctx, input.placeId)
  }
  const fallback = await defaultPlace(ctx)
  const ingredients = (await ingredientIndex(ctx)).filter(
    (i) => i.status === 'active' && (i.kind === 'bought' || i.stocked),
  )
  const active = new Set(ingredients.map((i) => i.id))
  const usual = new Map(
    (
      await ctx.tx
        .selectFrom('stock.branchIngredient')
        .select(['ingredientId', 'placeId'])
        .where('branchId', '=', ctx.branch)
        .execute()
    ).map((r) => [r.ingredientId, r.placeId]),
  )
  const held = await ctx.tx
    .selectFrom('stock.level')
    .select((eb) => ['ingredientId', 'placeId', eb.fn.sum<string>('qty').as('qty')])
    .where('branchId', '=', ctx.branch)
    .groupBy(['ingredientId', 'placeId'])
    .execute()
  const pairs = new Map<string, { ingredientId: string; placeId: string }>()
  const add = (ingredientId: string, placeId: string) => {
    if (active.has(ingredientId)) pairs.set(`${ingredientId}:${placeId}`, { ingredientId, placeId })
  }
  for (const level of held) if (Number(level.qty) !== 0) add(level.ingredientId, level.placeId)
  for (const i of ingredients) {
    const placeId = usual.get(i.id) ?? fallback
    if (![...pairs.values()].some((p) => p.ingredientId === i.id)) add(i.id, placeId)
  }
  let lines = [...pairs.values()]
  if (input.kind === 'place') lines = lines.filter((l) => l.placeId === input.placeId)
  if (input.kind === 'daily') {
    const counted = await sql<{ ingredientId: string; last: string }>`
      select l.ingredient_id, max(l.updated_at) as last from stock.count_line l
      join stock.count c on c.id = l.count_id
      where c.branch_id = ${ctx.branch} and l.counted_qty is not null group by l.ingredient_id`.execute(
      ctx.tx,
    )
    const last = new Map(counted.rows.map((r) => [r.ingredientId, String(r.last)]))
    const use = await recentUse(ctx)
    const book = await loadBook(ctx)
    const worth = (id: string) => costOf(use.get(id)?.qty ?? 0, book.unit(id).cost)
    const chosen = new Set(
      [...new Set(lines.map((l) => l.ingredientId))]
        // Longest not counted first; among those, what is worth the most.
        .sort((a, b) => (last.get(a) ?? '').localeCompare(last.get(b) ?? '') || worth(b) - worth(a))
        .slice(0, DAILY_ITEMS),
    )
    lines = lines.filter((l) => chosen.has(l.ingredientId))
  }
  if (input.kind === 'tonight') {
    const chosen = await mattersTonight(ctx, lines, held)
    lines = lines.filter((l) => chosen.has(l.ingredientId))
  }
  if (lines.length === 0) throw invalid('nothing_to_count', 'Add ingredients first, then count them')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('stock.count')
    .values({
      id,
      companyId: ctx.companyId,
      createdAt: ctx.now.toISOString(),
      branchId: ctx.branch,
      kind: input.kind,
      startedBy: ctx.actor.id,
      startedByName: ctx.actor.name,
    })
    .execute()
  await ctx.tx
    .insertInto('stock.countLine')
    .values(
      lines.map((l) => ({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        countId: id,
        ...l,
      })),
    )
    .execute()
  await ctx.live('stock.count', { id })
  return { id }
}

async function countLines(
  ctx: Ctx,
  countId: string,
): Promise<(CountLine & { expectedQty: number | null })[]> {
  const rows = await ctx.tx
    .selectFrom('stock.countLine as l')
    .innerJoin('stock.ingredient as i', 'i.id', 'l.ingredientId')
    .leftJoin('stock.branchIngredient as b', (join) =>
      join.onRef('b.ingredientId', '=', 'l.ingredientId').onRef('b.branchId', '=', 'l.branchId'),
    )
    .select(['l.ingredientId', 'l.placeId', 'l.countedQty', 'l.expectedQty', 'l.countedByName', 'i.category'])
    .where('l.countId', '=', countId)
    .orderBy('b.walkOrder', (order) => order.asc().nullsLast())
    .orderBy('i.category')
    .orderBy('i.name')
    .execute()
  const ingredients = new Map(
    (
      await ingredientIndex(
        ctx,
        rows.map((r) => r.ingredientId),
      )
    ).map((i) => [i.id, i]),
  )
  return rows.flatMap((r) => {
    const i = ingredients.get(r.ingredientId)
    if (!i) return []
    return [
      {
        ingredientId: r.ingredientId,
        placeId: r.placeId,
        name: i.name,
        nameAr: i.nameAr,
        baseUnit: i.baseUnit,
        bottleQty: i.bottleQty,
        bottleFullG: i.bottleFullG,
        bottleTareG: i.bottleTareG,
        packs: i.packs,
        countedQty: r.countedQty,
        countedBy: r.countedByName,
        expectedQty: r.expectedQty,
      },
    ]
  })
}

/** Blind: what the books say is left out, so people count what is there. */
export async function countSheet(ctx: Ctx, id: string) {
  const count = await oneCount(ctx, id)
  const lines = (await countLines(ctx, id)).map(({ expectedQty: _, ...line }) => line)
  const merged = await mergedInto(ctx)
  const codes = await ctx.tx.selectFrom('stock.barcode').select(['code', 'ingredientId']).execute()
  const barcodes = codes.map((b) => ({ ...b, ingredientId: merged.get(b.ingredientId) ?? b.ingredientId }))
  return { count, places: await listPlaces(ctx), lines, barcodes }
}

export async function arrangeShelf(ctx: Ctx, ingredientIds: readonly string[]) {
  await ctx.lock(`stock.shelf:${ctx.branch}`)
  const known = new Set((await ingredientIndex(ctx, [...ingredientIds])).map((i) => i.id))
  for (const [walkOrder, ingredientId] of ingredientIds.entries()) {
    if (!known.has(ingredientId)) throw notFound('Ingredient')
    await ctx.tx
      .insertInto('stock.branchIngredient')
      .values({
        id: sql<string>`platform.stable_id('stock.branch_ingredient', ${ctx.branch}::text, ${ingredientId}::text)`,
        companyId: ctx.companyId,
        branchId: ctx.branch,
        ingredientId,
        walkOrder,
      })
      .onConflict((c) => c.columns(['branchId', 'ingredientId']).doUpdateSet({ walkOrder }))
      .execute()
  }
  await ctx.live('stock.count')
  return { ok: true as const }
}

export async function linkBarcode(ctx: Ctx, code: string, ingredientId: string) {
  const [ingredient] = await ingredientIndex(ctx, [ingredientId])
  if (!ingredient) throw notFound('Ingredient')
  await ctx.tx
    .insertInto('stock.barcode')
    .values({
      id: sql<string>`platform.stable_id('stock.barcode', ${ctx.companyId}::text, ${code}::text)`,
      companyId: ctx.companyId,
      code,
      ingredientId,
    })
    .onConflict((c) => c.columns(['companyId', 'code']).doUpdateSet({ ingredientId }))
    .execute()
  await ctx.audit('stock.barcode_saved', { entity: 'ingredient', entityId: ingredientId, details: { code } })
  await ctx.live('stock.count', { branchId: null })
  return { ok: true as const }
}

/** What the books held on that shelf a while ago: what they hold now, less what has moved since. */
async function heldBefore(ctx: Ctx, ingredientId: string, placeId: string, since: string): Promise<number> {
  const moved = await ctx.tx
    .selectFrom('stock.movement')
    .select((eb) => eb.fn.sum<string>('qty').as('qty'))
    .where('branchId', '=', ctx.branch)
    .where('ingredientId', '=', ingredientId)
    .where('placeId', '=', placeId)
    .where('at', '>', since)
    .executeTakeFirst()
  return (await onHand(ctx, ingredientId, placeId)) - Number(moved?.qty ?? 0)
}

export async function enterLine(
  ctx: Ctx,
  countId: string,
  input: { ingredientId: string; placeId: string; qty: number | null; ageSeconds?: number | undefined },
) {
  if ((await lockCount(ctx, countId)) !== 'open') throw conflict('count_closed', 'This count is finished')
  await requirePlace(ctx, input.placeId)
  const [ingredient] = await ingredientIndex(ctx, [input.ingredientId])
  if (!ingredient) throw notFound('Ingredient')
  await refuseUnderAge(ctx, [input.ingredientId])
  await lockStock(ctx, [input.ingredientId])
  const values = {
    countedQty: input.qty,
    expectedQty:
      input.qty === null
        ? null
        : await heldBefore(
            ctx,
            input.ingredientId,
            input.placeId,
            new Date(ctx.now.getTime() - (input.ageSeconds ?? 0) * 1_000).toISOString(),
          ),
    countedByName: input.qty === null ? null : ctx.actor.name,
  }
  await ctx.tx
    .insertInto('stock.countLine')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      countId,
      ingredientId: input.ingredientId,
      placeId: input.placeId,
      ...values,
    })
    .onConflict((c) => c.columns(['countId', 'ingredientId', 'placeId']).doUpdateSet(values))
    .execute()
  await ctx.live('stock.count', { id: countId })
  return { ok: true as const }
}

export async function submitCount(ctx: Ctx, id: string) {
  if ((await lockCount(ctx, id)) !== 'open') throw conflict('count_closed', 'This count is finished')
  const count = await oneCount(ctx, id)
  if (count.counted === 0) throw invalid('nothing_counted', 'Enter at least one quantity first')
  await ctx.tx.updateTable('stock.count').set({ status: 'submitted' }).where('id', '=', id).execute()
  await ctx.notify({
    kind: 'stock.count_ready',
    params: { by: ctx.actor.name },
    link: `/stock/count?id=${id}`,
    permission: 'stock.approve_count',
    dedupeKey: `stock.count_ready:${id}:${ctx.now.toISOString()}`,
  })
  await ctx.live('stock.count', { id })
  return { ok: true as const }
}

/** Only shelves that were counted can differ. Uncounted ones keep what the books say. */
async function differences(ctx: Ctx, id: string) {
  const book = await loadBook(ctx)
  return (await countLines(ctx, id))
    .filter((l) => l.countedQty !== null)
    .map((l) => {
      const differenceQty = (l.countedQty ?? 0) - (l.expectedQty ?? 0)
      const micro = Math.sign(differenceQty) * costOf(Math.abs(differenceQty), book.unit(l.ingredientId).cost)
      return { ...l, expectedQty: l.expectedQty ?? 0, differenceQty, micro }
    })
}

export async function reviewCount(ctx: Ctx, id: string) {
  const count = await oneCount(ctx, id)
  const withCost = ctx.can('stock.view_cost')
  const lines = await differences(ctx, id)
  return {
    count,
    lines: lines
      .sort((a, b) => a.micro - b.micro)
      .map(({ micro, ...l }) => ({ ...l, differenceFils: withCost ? microToFils(micro) : null })),
    totalFils: withCost ? microToFils(lines.reduce((s, l) => s + l.micro, 0)) : null,
  }
}

export async function closeCount(ctx: Ctx, id: string, action: 'approve' | 'reopen' | 'cancel') {
  const status = await lockCount(ctx, id)
  if (status === 'approved' || status === 'cancelled')
    throw conflict('count_closed', 'This count is finished')
  if (action !== 'approve') {
    if (action === 'reopen') {
      await ctx.lock(`stock.count:${ctx.branch}`)
      const other = await ctx.tx
        .selectFrom('stock.count')
        .select('id')
        .where('branchId', '=', ctx.branch)
        .where('status', '=', 'open')
        .where('id', '!=', id)
        .executeTakeFirst()
      if (other) throw conflict('count_open', 'Another count is going on')
    }
    await ctx.tx
      .updateTable('stock.count')
      .set({ status: action === 'reopen' ? 'open' : 'cancelled' })
      .where('id', '=', id)
      .execute()
  } else {
    if (status !== 'submitted') throw conflict('count_not_ready', 'Finish counting first')
    const lines = await differences(ctx, id)
    const day = await today(ctx)
    const moves: Move[] = lines.map((l) => ({
      ingredientId: l.ingredientId,
      placeId: l.placeId,
      qty: l.differenceQty,
      kind: 'count',
      sourceId: id,
      lineKey: `${l.ingredientId}:${l.placeId}`,
      valueMicro: l.micro,
    }))
    await post(ctx, moves, day)
    const valueFils = microToFils(lines.reduce((s, l) => s + l.micro, 0))
    if (valueFils !== 0) {
      await ctx.emit('stock.value_changed', { sourceId: id, kind: 'count', valueFils, businessDay: day })
    }
    await ctx.tx.updateTable('stock.count').set({ status: 'approved' }).where('id', '=', id).execute()
    // Also where the count agreed with the books: what was said against stock is settled.
    await levelsChanged(
      ctx,
      lines.map((l) => l.ingredientId),
    )
    await ctx.audit('stock.counted', {
      entity: 'count',
      entityId: id,
      details: { lines: lines.length, valueFils },
    })
  }
  await ctx.live('stock.count', { id })
  return { ok: true as const }
}
