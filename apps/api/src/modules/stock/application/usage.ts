import type { LogEntry, ProductionInput, UsageInput } from '@mubinflow/contracts'
import { addDays, costOf, microToFils } from '@mubinflow/core'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { hasFile, protectFile } from '../../../platform/files.ts'
import { type Asking, askIfSaved, mayRepeat, savedSince } from '../../../platform/sent-again.ts'
import { itemIndex } from '../../catalog/index.ts'
import { fromStock, usableQuantities } from '../domain/recipes.ts'
import { takeFefo } from '../domain/stock.ts'
import { assertRoom } from './apart.ts'
import type { LoadedBook } from './book.ts'
import { ingredientIndex, requirePlace } from './ingredients.ts'
import { lockStock, type Move, post, requireInStock, today } from './movements.ts'
import { bookInUse } from './substitutes.ts'
import { refuseUnderAge } from './under-age.ts'

export function consume(
  book: LoadedBook,
  parts: ReadonlyMap<string, number>,
  about: Pick<Move, 'kind' | 'sourceId' | 'placeId' | 'note'>,
) {
  let micro = 0
  const moves: Move[] = [...parts].map(([ingredientId, qty]) => {
    const value = costOf(qty, book.unit(ingredientId).cost)
    micro += value
    return { ...about, ingredientId, qty: -qty, valueMicro: -value }
  })
  return { moves, micro }
}

/** What was already recorded under this key, as it was recorded. */
async function savedBefore(ctx: Ctx, sendingKey: string) {
  await ctx.lock(`stock.sending:${sendingKey}`)
  const found = await ctx.tx
    .selectFrom('stock.log')
    .select(['ingredientId', 'menuItemId', 'qty', 'at'])
    .where('sendingKey', '=', sendingKey)
    .executeTakeFirst()
  if (!found) return null
  const ingredient = found.ingredientId ? (await ingredientIndex(ctx, [found.ingredientId]))[0] : undefined
  const named = ingredient ?? (await itemIndex(ctx)).find((i) => i.id === found.menuItemId)
  return {
    ok: true as const,
    already: {
      name: named?.name ?? '',
      nameAr: named?.nameAr ?? null,
      qty: found.qty,
      baseUnit: ingredient?.baseUnit ?? null,
      at: found.at,
    },
  }
}

/** Asks when an equal entry of the last minutes is news to the screen that sends. */
async function askAboutEqual(
  ctx: Ctx,
  input: Asking,
  entry: {
    kind: LogEntry['kind']
    ingredientId: string | null
    menuItemId: string | null
    qty: number
    reason: string | null
  },
) {
  if (!mayRepeat(input)) return
  const equal = await ctx.tx
    .selectFrom('stock.log')
    .select(['sendingKey', 'at', 'byName as by'])
    .where('branchId', '=', ctx.branch)
    .where('kind', '=', entry.kind)
    .where('ingredientId', entry.ingredientId ? '=' : 'is', entry.ingredientId)
    .where('menuItemId', entry.menuItemId ? '=' : 'is', entry.menuItemId)
    .where('qty', '=', entry.qty)
    .where('reason', entry.reason ? '=' : 'is', entry.reason)
    .where('at', '>=', savedSince(ctx))
    .orderBy('at', 'desc')
    .execute()
  askIfSaved(input, equal)
}

/** Food thrown away, or eaten by the team. Takes the ingredients out of stock and records the value. */
export async function recordUsage(ctx: Ctx, input: z.output<typeof UsageInput>) {
  // Before anything is judged: the stock may be short because of this very sending.
  const before = input.sendingKey ? await savedBefore(ctx, input.sendingKey) : null
  if (before) return before
  await askAboutEqual(ctx, input, {
    kind: input.kind,
    ingredientId: input.ingredientId ?? null,
    menuItemId: input.menuItemId ?? null,
    qty: input.qty,
    reason: input.reason ?? null,
  })
  if (input.placeId) await requirePlace(ctx, input.placeId)
  const book = await bookInUse(ctx)
  let parts: Map<string, number>
  if (input.ingredientId) {
    if (!book.ingredients.has(input.ingredientId)) throw notFound('Ingredient')
    parts = new Map([[input.ingredientId, input.qty]])
  } else {
    const menuItemId = input.menuItemId ?? ''
    const item = (await itemIndex(ctx)).find((i) => i.id === menuItemId)
    if (!item) throw notFound('Menu item')
    const usable = usableQuantities(book, {
      menuItemId,
      qty: input.qty,
      byWeight: item.soldBy === 'weight',
      options: [],
    })
    // Unsold bread is still written down where nobody has written a recipe: the count, and no stock to take.
    if (!usable && input.kind !== 'waste') {
      throw invalid('no_recipe', 'This dish has no recipe yet, so its ingredients are not known')
    }
    parts = usable ? fromStock(book, usable) : new Map()
  }
  await refuseUnderAge(ctx, [...parts.keys()])
  await requireInStock(
    ctx,
    [...parts].map(([ingredientId, qty]) => ({ ingredientId, qty })),
  )
  const id = ctx.newId()
  const day = await today(ctx)
  const { moves, micro } = consume(book, parts, {
    kind: input.kind,
    sourceId: id,
    placeId: input.placeId ?? undefined,
    note: input.note ?? null,
  })
  await post(ctx, moves, day)
  await noteUsage(ctx, { ...input, id, day, valueMicro: micro, byName: ctx.actor.name })
  return { ok: true as const, already: undefined }
}

/** The page of the waste book: what it was, why, who, and the loss for the accounts. */
export async function noteUsage(
  ctx: Ctx,
  entry: Pick<z.output<typeof UsageInput>, 'kind' | 'qty'> &
    Partial<z.output<typeof UsageInput>> & { id: string; day: string; valueMicro: number; byName: string },
): Promise<void> {
  // A photo of what was thrown away shows the inside of the kitchen. Taken in the cloud for a branch with its own server,
  // it may not have reached that server yet.
  if (entry.photoFileId && (await hasFile(ctx, entry.photoFileId))) {
    await protectFile(ctx, entry.photoFileId, 'stock.waste')
  }
  await ctx.tx
    .insertInto('stock.log')
    .values({
      id: entry.id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      at: ctx.now.toISOString(),
      kind: entry.kind,
      ingredientId: entry.ingredientId ?? null,
      menuItemId: entry.menuItemId ?? null,
      qty: entry.qty,
      reason: entry.reason ?? null,
      note: entry.note ?? null,
      photoFileId: entry.photoFileId ?? null,
      byName: entry.byName,
      valueMicro: entry.valueMicro,
      sendingKey: entry.sendingKey ?? null,
    })
    .execute()
  const valueFils = microToFils(entry.valueMicro)
  if (valueFils !== 0) {
    await ctx.emit('stock.value_changed', {
      sourceId: entry.id,
      kind: entry.kind,
      valueFils: -valueFils,
      businessDay: entry.day,
    })
  }
  await ctx.audit(entry.kind === 'waste' ? 'stock.wasted' : 'stock.staff_meal', {
    entity: 'stock_log',
    entityId: entry.id,
    details: { qty: entry.qty, reason: entry.reason ?? null },
  })
}

/** A batch of a prepared item: its ingredients leave stock, the batch comes in with its expiry date. */
export async function produce(ctx: Ctx, input: z.output<typeof ProductionInput>) {
  const before = input.sendingKey ? await savedBefore(ctx, input.sendingKey) : null
  if (before) return before
  await askAboutEqual(ctx, input, {
    kind: 'production',
    ingredientId: input.ingredientId,
    menuItemId: null,
    qty: input.actualQty ?? input.plannedQty,
    reason: null,
  })
  if (input.placeId) await requirePlace(ctx, input.placeId)
  const [item] = await ingredientIndex(ctx, [input.ingredientId])
  if (!item) throw notFound('Ingredient')
  const book = await bookInUse(ctx)
  const recipe = book.recipe('prep', item.id)
  if (item.kind !== 'prepared' || !recipe) throw invalid('no_recipe', 'Give this item a recipe first')
  if (!item.stocked)
    throw invalid('not_stocked', 'Turn on "kept in stock" for this item before recording batches')
  const parts = new Map(
    recipe.lines
      .filter((l) => l.mode === 'add')
      .map((l) => [l.ingredientId, Math.round((l.qty * input.plannedQty) / recipe.outputQty)]),
  )
  const inputs = fromStock(book, parts)
  await refuseUnderAge(ctx, [...inputs.keys()])
  await requireInStock(
    ctx,
    [...inputs].map(([ingredientId, qty]) => ({ ingredientId, qty })),
  )
  const id = ctx.newId()
  const day = await today(ctx)
  const { moves, micro } = consume(book, inputs, { kind: 'production_out', sourceId: id })
  await post(ctx, moves, day)
  const actual = input.actualQty ?? input.plannedQty
  const value = costOf(actual, book.unit(item.id).cost)
  const expiresOn = input.expiresOn ?? (item.shelfLifeDays ? addDays(day, item.shelfLifeDays) : null)
  // Chilled food that is ready to eat and held more than 6 hours carries a date (Dubai Food Code).
  if (item.storage === 'chilled' && !expiresOn) {
    throw invalid('chilled_expiry_needed', 'Chilled prepared food needs a use-by date')
  }
  const batchId = ctx.newId()
  await ctx.tx
    .insertInto('stock.batch')
    .values({
      id: batchId,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      ingredientId: item.id,
      code: `${day} #${await ctx.nextNumber('stock.batch')}`,
      expiresOn,
      receivedOn: day,
    })
    .execute()
  await post(
    ctx,
    [
      {
        ingredientId: item.id,
        qty: actual,
        kind: 'production_in',
        sourceId: id,
        batchId,
        placeId: input.placeId ?? undefined,
        valueMicro: value,
      },
    ],
    day,
  )
  await ctx.tx
    .insertInto('stock.log')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      at: ctx.now.toISOString(),
      kind: 'production',
      ingredientId: item.id,
      qty: actual,
      byName: ctx.actor.name,
      valueMicro: value,
      sendingKey: input.sendingKey ?? null,
    })
    .execute()
  // A batch that came out short is worth less than what went into it.
  const difference = microToFils(value) - microToFils(micro)
  if (difference !== 0) {
    await ctx.emit('stock.value_changed', {
      sourceId: id,
      kind: 'production',
      valueFils: difference,
      businessDay: day,
    })
  }
  await ctx.audit('stock.produced', {
    entity: 'stock_log',
    entityId: id,
    details: { name: item.name, qty: actual },
  })
  return { ok: true as const, already: undefined }
}

export async function recentLog(ctx: Ctx): Promise<LogEntry[]> {
  const rows = await ctx.tx
    .selectFrom('stock.log')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .orderBy('at', 'desc')
    .orderBy('createdAt', 'desc')
    .limit(100)
    .execute()
  const ingredients = new Map((await ingredientIndex(ctx)).map((i) => [i.id, i]))
  const dishes = rows.some((r) => r.menuItemId)
    ? new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
    : new Map()
  const withCost = ctx.can('stock.view_cost')
  return rows.map((r) => {
    const ingredient = r.ingredientId ? ingredients.get(r.ingredientId) : undefined
    const named = ingredient ?? dishes.get(r.menuItemId ?? '')
    return {
      id: r.id,
      at: r.at,
      kind: r.kind as LogEntry['kind'],
      name: named?.name ?? '',
      nameAr: named?.nameAr ?? null,
      qty: r.qty,
      baseUnit: ingredient?.baseUnit ?? null,
      reason: r.reason as LogEntry['reason'],
      by: r.byName,
      photoFileId: r.photoFileId,
      valueFils: withCost ? microToFils(r.valueMicro) : null,
    }
  })
}

export async function choices(ctx: Ctx) {
  const ingredients = (await ingredientIndex(ctx)).filter((i) => i.status === 'active')
  const dishes = (await itemIndex(ctx))
    .filter((i) => i.status === 'active')
    .map((i) => ({ menuItemId: i.id, name: i.name, nameAr: i.nameAr }))
  return { ingredients, dishes }
}

/** Moves what is there from one store room to another, oldest dates first. Batches keep their numbers. */
export async function movePlace(
  ctx: Ctx,
  input: { ingredientId: string; fromPlaceId: string; toPlaceId: string; qty: number },
) {
  if (input.fromPlaceId === input.toPlaceId) throw invalid('same_place', 'Choose another store room')
  await requirePlace(ctx, input.fromPlaceId)
  await requirePlace(ctx, input.toPlaceId)
  await assertRoom(ctx, input.ingredientId, input.toPlaceId)
  await refuseUnderAge(ctx, [input.ingredientId])
  await lockStock(ctx, [input.ingredientId])
  const levels = await ctx.tx
    .selectFrom('stock.level as l')
    .leftJoin('stock.batch as b', 'b.id', 'l.batchId')
    .select(['l.batchId', 'l.placeId', 'l.qty', 'b.expiresOn', 'b.receivedOn'])
    .where('l.branchId', '=', ctx.branch)
    .where('l.ingredientId', '=', input.ingredientId)
    .where('l.placeId', '=', input.fromPlaceId)
    .execute()
  if (levels.reduce((s, l) => s + l.qty, 0) < input.qty) {
    throw invalid('not_enough_there', 'There is not that much in this store room')
  }
  const sourceId = ctx.newId()
  const takes = takeFefo(levels, input.qty, input.fromPlaceId)
  await post(
    ctx,
    takes.flatMap((t, i) => {
      const move = { ingredientId: input.ingredientId, batchId: t.batchId, kind: 'move' as const, sourceId }
      return [
        { ...move, placeId: input.fromPlaceId, qty: -t.qty, valueMicro: 0, lineKey: `out ${i}` },
        { ...move, placeId: input.toPlaceId, qty: t.qty, valueMicro: 0, lineKey: `in ${i}` },
      ]
    }),
  )
  await ctx.audit('stock.moved', { entity: 'ingredient', entityId: input.ingredientId })
  return { ok: true as const }
}
