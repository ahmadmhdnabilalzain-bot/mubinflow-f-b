import type { MovementKind } from '@mubinflow/contracts'
import { businessDay, costOf, readableQty, type UnitCostMicro } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { blockedStock } from '../../compliance/index.ts'
import { getBranch } from '../../identity/index.ts'
import { fromStock, usableQuantities } from '../domain/recipes.ts'
import { crossings, takeFefo } from '../domain/stock.ts'
import { rightRoom, roomsOf } from './apart.ts'
import { costingSettings, type LoadedBook, loadBook } from './book.ts'
import { shareDeliveryCosts } from './delivery-costs.ts'
import { ingredientIndex } from './ingredients.ts'
import { mergedInto } from './merged.ts'
import { levelsChanged } from './portions.ts'

export interface Move {
  ingredientId: string
  /** Signed, milli base units. */
  qty: number
  kind: MovementKind
  sourceId: string
  lineKey?: string
  /** Leave out to use the place this ingredient is normally used from. */
  placeId?: string | undefined
  /** Leave out on the way out to take what expires first. */
  batchId?: string | null | undefined
  /** Signed value. Leave out to value at unitCost. */
  valueMicro?: number | undefined
  unitCost?: UnitCostMicro
  note?: string | null
}

export const today = async (ctx: Ctx) => businessDay(ctx.now, (await getBranch(ctx)).closingHour)

/** The first storage place of the branch, made on first use so nobody has to set places up. */
export async function defaultPlace(ctx: Ctx): Promise<string> {
  const find = () =>
    ctx.tx
      .selectFrom('stock.place')
      .select('id')
      .where('branchId', '=', ctx.branch)
      .orderBy('position')
      .orderBy('createdAt')
      .limit(1)
      .executeTakeFirst()
  const first = await find()
  if (first) return first.id
  await ctx.lock(`stock.places:${ctx.branch}`)
  const again = await find()
  if (again) return again.id
  const id = ctx.newId()
  await ctx.tx
    .insertInto('stock.place')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, name: 'Store room', nameAr: 'المخزن' })
    .execute()
  return id
}

/** Makes other work on the same stock wait. Always in the same order, so two sales cannot block each other. */
export async function lockStock(ctx: Ctx, ingredientIds: Iterable<string>): Promise<void> {
  for (const id of [...new Set(ingredientIds)].sort()) await ctx.lock(`stock:${ctx.branch}:${id}`)
}

export async function onHand(ctx: Ctx, ingredientId: string, placeId?: string): Promise<number> {
  let query = ctx.tx
    .selectFrom('stock.level')
    .select((eb) => eb.fn.sum<string>('qty').as('qty'))
    .where('branchId', '=', ctx.branch)
    .where('ingredientId', '=', ingredientId)
  if (placeId) query = query.where('placeId', '=', placeId)
  return Number((await query.executeTakeFirst())?.qty ?? 0)
}

/** Where the company asks for it, nothing is taken by hand that the books say is not there. */
export async function requireInStock(ctx: Ctx, wanted: readonly { ingredientId: string; qty: number }[]) {
  if ((await costingSettings(ctx)).belowZero === 'allow') return
  const short: string[] = []
  for (const { ingredientId, qty } of wanted) {
    if (qty > (await onHand(ctx, ingredientId))) short.push(ingredientId)
  }
  if (short.length === 0) return
  const names = (await ingredientIndex(ctx, short)).map((i) => i.name).join(', ')
  throw invalid('below_zero', `There is not that much in stock: ${names}. Count it first`, { names })
}

/** What of an ingredient may be used now, and what is on the shelf but blocked by food safety. */
export async function usable(
  ctx: Ctx,
  ingredientId: string,
  blocked: ReadonlySet<string>,
): Promise<{ qty: number; blockedQty: number }> {
  const all = await onHand(ctx, ingredientId)
  if (blocked.size === 0) return { qty: all, blockedQty: 0 }
  const row = await ctx.tx
    .selectFrom('stock.level')
    .select((eb) => eb.fn.sum<string>('qty').as('qty'))
    .where('branchId', '=', ctx.branch)
    .where('ingredientId', '=', ingredientId)
    .where('batchId', 'in', [...blocked])
    .executeTakeFirst()
  const blockedQty = Number(row?.qty ?? 0)
  return { qty: all - blockedQty, blockedQty }
}

/** What is cooked, eaten or sent to another branch. A blocked batch is never taken for it. */
const USES: ReadonlySet<MovementKind> = new Set(['sale', 'staff_meal', 'production_out', 'transfer_out'])

/** The one way stock changes: writes movements, then raises the alerts for levels that were crossed. */
export async function post(ctx: Ctx, moves: Move[], day?: string): Promise<void> {
  // Something still coming in or going out under a joined name belongs to the ingredient that stayed.
  const merged = await mergedInto(ctx)
  const real = moves
    .filter((m) => m.qty !== 0)
    .map((m) =>
      m.kind === 'join' ? m : { ...m, ingredientId: merged.get(m.ingredientId) ?? m.ingredientId },
    )
  if (real.length === 0) return
  const branchId = ctx.branch
  await lockStock(
    ctx,
    real.map((m) => m.ingredientId),
  )
  const businessDate = day ?? (await today(ctx))
  const ids = [...new Set(real.map((m) => m.ingredientId))]
  const usual = new Map(
    (
      await ctx.tx
        .selectFrom('stock.branchIngredient')
        .select(['ingredientId', 'placeId'])
        .where('branchId', '=', branchId)
        .where('ingredientId', 'in', ids)
        .execute()
    ).map((r) => [r.ingredientId, r.placeId]),
  )
  const fallback = await defaultPlace(ctx)
  const rooms = await roomsOf(ctx)
  const kinds = new Map(
    (
      await ctx.tx
        .selectFrom('stock.ingredient')
        .select(['id', 'containsPork', 'category'])
        .where('id', 'in', ids)
        .execute()
    ).map((i) => [i.id, i]),
  )
  const before = new Map<string, number>()
  const blocked = await blockedStock(ctx)
  for (const id of ids) before.set(id, (await usable(ctx, id, blocked)).qty)

  for (const move of real) {
    const item = kinds.get(move.ingredientId)
    const planned = usual.get(move.ingredientId) ?? fallback
    // What comes in with no room named goes where it may be kept.
    const placeId = move.placeId ?? (item && move.qty > 0 ? rightRoom(rooms, item, planned) : planned)
    let takes: { batchId: string | null; placeId: string; qty: number }[]
    if (move.qty > 0 || move.batchId !== undefined) {
      takes = [{ batchId: move.batchId ?? null, placeId, qty: move.qty }]
    } else {
      let query = ctx.tx
        .selectFrom('stock.level as l')
        .leftJoin('stock.batch as b', 'b.id', 'l.batchId')
        .select(['l.batchId', 'l.placeId', 'l.qty', 'b.expiresOn', 'b.receivedOn'])
        .where('l.branchId', '=', branchId)
        .where('l.ingredientId', '=', move.ingredientId)
      if (move.placeId) query = query.where('l.placeId', '=', move.placeId)
      const levels = await query.execute()
      const free = USES.has(move.kind) ? levels.filter((l) => !l.batchId || !blocked.has(l.batchId)) : levels
      const first = move.kind === 'return' ? blocked : undefined
      takes = takeFefo(free, -move.qty, placeId, first).map((t) => ({ ...t, qty: -t.qty }))
    }
    const total = move.valueMicro ?? Math.sign(move.qty) * costOf(Math.abs(move.qty), move.unitCost ?? 0)
    let valued = 0
    for (const [i, take] of takes.entries()) {
      // The last part takes the rounding, so the parts add up to the whole.
      const value = i === takes.length - 1 ? total - valued : Math.round((total * take.qty) / move.qty)
      valued += value
      await ctx.tx
        .insertInto('stock.movement')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId,
          placeId: take.placeId,
          ingredientId: move.ingredientId,
          batchId: take.batchId,
          kind: move.kind,
          qty: take.qty,
          valueMicro: value,
          sourceId: move.sourceId,
          lineKey: move.lineKey ?? '',
          businessDay: businessDate,
          at: ctx.now.toISOString(),
          note: move.note ?? null,
        })
        .execute()
    }
  }
  await shareDeliveryCosts(ctx, [
    ...new Set(real.filter((m) => m.kind === 'receipt').map((m) => m.ingredientId)),
  ])
  await alertCrossings(ctx, before, blocked)
  await levelsChanged(ctx, ids)
  await ctx.live('stock')
}

/** Menu items whose recipe needs this ingredient, and those among them that have everything again. */
async function dishesWith(ctx: Ctx, book: LoadedBook, ingredientId: string, blocked: ReadonlySet<string>) {
  const all: { id: string; needs: string[] }[] = []
  for (const key of book.recipes.keys()) {
    const [kind, id = ''] = key.split(':')
    if (kind !== 'item') continue
    const usable = usableQuantities(book, { menuItemId: id, qty: 1_000, options: [] })
    const needs = [...fromStock(book, usable ?? new Map()).keys()]
    if (needs.includes(ingredientId)) all.push({ id, needs })
  }
  const available: string[] = []
  const stock = new Map<string, Awaited<ReturnType<typeof usable>>>()
  for (const dish of all) {
    let ok = true
    for (const need of dish.needs) {
      const have = stock.get(need) ?? (await usable(ctx, need, blocked))
      stock.set(need, have)
      // Never delivered or counted (exactly zero) says nothing about whether it can be made.
      if (have.qty < 0 || (have.qty === 0 && have.blockedQty > 0)) ok = false
    }
    if (ok) available.push(dish.id)
  }
  return { all: all.map((d) => d.id), available }
}

export async function alertCrossings(
  ctx: Ctx,
  before: ReadonlyMap<string, number>,
  blocked: ReadonlySet<string>,
): Promise<void> {
  let book: LoadedBook | undefined
  const fallen: Fallen[] = []
  // A joined ingredient is emptied into its keeper. That is not running low.
  const joined = await mergedInto(ctx)
  for (const [ingredientId, was] of before) {
    if (joined.has(ingredientId)) continue
    const { qty: now } = await usable(ctx, ingredientId, blocked)
    const level = await ctx.tx
      .selectFrom('stock.branchIngredient')
      .select('reorderQty')
      .where('branchId', '=', ctx.branch)
      .where('ingredientId', '=', ingredientId)
      .executeTakeFirst()
    const reorderQty = level?.reorderQty ?? null
    const crossed = crossings(was, now, reorderQty)
    if (!crossed.low && !crossed.depleted && !crossed.replenished) continue
    if (crossed.low) fallen.push({ ingredientId, now, reorderQty: reorderQty ?? 0 })
    if (crossed.depleted || crossed.replenished) {
      book ??= await loadBook(ctx)
      const dishes = await dishesWith(ctx, book, ingredientId, blocked)
      if (crossed.depleted) {
        await ctx.emit('stock.depleted', { ingredientId, menuItemIds: dishes.all })
      } else {
        await ctx.emit('stock.replenished', { ingredientId, menuItemIds: dishes.available })
      }
    }
  }
  await announceLow(ctx, fallen)
}

export interface Fallen {
  ingredientId: string
  now: number
  reorderQty: number
}

/**
 * Tells at once that ingredients fell under their level: one message, also when one sale took several under. The morning
 * list (`alertLow`) repeats everything still to order.
 */
export async function announceLow(ctx: Ctx, fallen: readonly Fallen[]) {
  if (fallen.length === 0) return
  const rows = await ctx.tx
    .selectFrom('stock.ingredient')
    .select(['id', 'name', 'nameAr', 'baseUnit'])
    .where(
      'id',
      'in',
      fallen.map((f) => f.ingredientId),
    )
    .execute()
  const text = (qty: number, baseUnit: string) => {
    const { value, unit } = readableQty(qty, baseUnit as 'g' | 'ml' | 'pc')
    return `${Math.round(value * 1_000) / 1_000} ${unit === 'pc' ? '×' : unit}`
  }
  const items = []
  for (const f of fallen) {
    const row = rows.find((r) => r.id === f.ingredientId)
    if (!row) continue
    await ctx.emit('stock.low', {
      ingredientId: f.ingredientId,
      name: row.name,
      onHandQty: f.now,
      reorderQty: f.reorderQty,
    })
    items.push({
      ...f,
      name: row.name,
      nameAr: row.nameAr ?? row.name,
      onHand: text(f.now, row.baseUnit),
      level: text(f.reorderQty, row.baseUnit),
    })
  }
  const [first] = items
  if (!first) return
  const one = items.length === 1
  await ctx.notify({
    kind: one ? 'stock.low' : 'stock.low_several',
    severity: 'warning',
    params: one
      ? { name: first.name, nameAr: first.nameAr, onHand: first.onHand, level: first.level }
      : {
          names: items.map((i) => `${i.name} (${i.onHand})`).join(', '),
          namesAr: items.map((i) => `${i.nameAr} (${i.onHand})`).join('، '),
        },
    link: one ? `/stock?item=${first.ingredientId}` : '/stock?show=low',
    permission: 'stock.manage',
  })
}
