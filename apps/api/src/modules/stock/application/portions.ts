/**
 * How many portions of each dish and option can still be made from what is there. Only the dishes that use what changed
 * are worked out. What the menu does with the figures is catalog's business.
 */
import { type EventPayload, RecipeInput } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { followsStock, itemIndex } from '../../catalog/index.ts'
import { blockedStock } from '../../compliance/index.ts'
import { listBranches } from '../../identity/index.ts'
import { fromStock, type Sold, usableQuantities } from '../domain/recipes.ts'
import { type LoadedBook, loadBook } from './book.ts'
import { usable } from './movements.ts'
import { saveRecipe } from './recipes.ts'
import { bookInUse } from './substitutes.ts'

type Dish = EventPayload<'stock.portions_changed'>['dishes'][number]

const soldOne = (kind: 'item' | 'option', id: string): Sold =>
  kind === 'item'
    ? { menuItemId: id, qty: 1_000, options: [] }
    : { menuItemId: null, qty: 1_000, options: [{ optionId: id, qty: 1 }] }

interface Needs {
  kind: 'item' | 'option'
  id: string
  /** The ways to make it: enough for any one of them is enough. */
  ways: Map<string, number>[]
}

/**
 * What one portion of each dish and option takes. A dish can also be made with an option that swaps an ingredient
 * (oat drink for milk), and the choices beside that option which change nothing stand for the ingredient swapped out.
 */
async function needsOf(ctx: Ctx, book: LoadedBook): Promise<Needs[]> {
  const needs = (sold: Sold) => {
    const wanted = usableQuantities(book, sold)
    return wanted?.size ? fromStock(book, wanted) : null
  }
  const out = new Map<string, Needs>()
  const add = (kind: Needs['kind'], id: string, way: Map<string, number>) => {
    const found = out.get(`${kind}:${id}`)
    if (found) found.ways.push(way)
    else out.set(`${kind}:${id}`, { kind, id, ways: [way] })
  }
  for (const key of book.recipes.keys()) {
    const [kind, id = ''] = key.split(':')
    if (kind !== 'item' && kind !== 'option') continue
    const way = needs(soldOne(kind, id))
    if (way) add(kind, id, way)
  }
  for (const item of await itemIndex(ctx)) {
    const base = needs(soldOne('item', item.id))
    if (!base) continue
    const groups = Map.groupBy(item.options, (o) => o.groupName)
    for (const options of groups.values()) {
      const swapped = new Set<string>()
      for (const option of options) {
        const way = needs({ menuItemId: item.id, qty: 1_000, options: [{ optionId: option.id, qty: 1 }] })
        const gone = way ? [...base.keys()].filter((i) => !way.has(i)) : []
        if (!way || gone.length === 0 || way.size === 0) continue
        if (![...way.keys()].some((i) => !base.has(i))) continue
        add('item', item.id, way)
        for (const i of gone) swapped.add(i)
      }
      if (swapped.size === 0) continue
      for (const option of options) {
        if (book.recipe('option', option.id)) continue
        add('option', option.id, new Map([...base].filter(([i]) => swapped.has(i))))
      }
    }
  }
  return [...out.values()]
}

interface Held {
  qty: number
  /** False: nothing was ever delivered or counted, or the figure is negative. It says nothing. */
  known: boolean
  freshAt: string | null
}

/** What came in or was counted says how much there is. What was only ever sold says nothing. */
async function held(ctx: Ctx, ingredientIds: readonly string[]): Promise<Map<string, Held>> {
  if (ingredientIds.length === 0) return new Map()
  const { rows } = await sql<{ ingredientId: string; freshAt: string | null }>`
    select i.id as ingredient_id, greatest(
      (select max(m.at) from stock.movement m
        where m.ingredient_id = i.id and m.branch_id = ${ctx.branch}
          and m.kind in ('opening', 'receipt', 'count', 'transfer_in', 'production_in')),
      (select max(c.updated_at) from stock.count_line l join stock.count c on c.id = l.count_id
        where l.ingredient_id = i.id and c.branch_id = ${ctx.branch} and c.status = 'approved'
          and l.counted_qty is not null)) as fresh_at
    from stock.ingredient i where i.id in (${sql.join(ingredientIds)})`.execute(ctx.tx)
  const blocked = await blockedStock(ctx)
  const out = new Map<string, Held>()
  for (const row of rows) {
    const { qty } = await usable(ctx, row.ingredientId, blocked)
    const freshAt = row.freshAt === null ? null : new Date(row.freshAt).toISOString()
    out.set(row.ingredientId, { qty, freshAt, known: freshAt !== null && qty >= 0 })
  }
  return out
}

type Made = Pick<Dish, 'portions' | 'portionsPacked' | 'short' | 'countNeeded' | 'freshAt'>

function canMake(book: LoadedBook, stock: ReadonlyMap<string, Held>, way: ReadonlyMap<string, number>): Made {
  const made: Made = { portions: null, portionsPacked: null, short: null, countNeeded: false, freshAt: null }
  for (const [ingredientId, need] of way) {
    const have = stock.get(ingredientId)
    const facts = book.ingredients.get(ingredientId)
    if (!have || !facts || need <= 0) continue
    if (have.freshAt && (made.freshAt === null || have.freshAt > made.freshAt)) made.freshAt = have.freshAt
    if (!have.known) {
      made.countNeeded = true
      continue
    }
    const can = Math.floor(have.qty / need)
    made.portionsPacked = made.portionsPacked === null ? can : Math.min(made.portionsPacked, can)
    if (facts.packaging) continue
    if (made.portions === null || can < made.portions) {
      const { name, nameAr, baseUnit } = facts
      made.portions = can
      made.short = { ingredientId, name, nameAr, qty: have.qty, baseUnit }
    }
  }
  return made
}

/** Announces how many portions can be made of everything that uses these ingredients. None given: of everything. */
export async function reportPortions(ctx: Ctx, changed: readonly string[]): Promise<void> {
  if (!ctx.branchId || !(await followsStock(ctx))) return
  const book = await bookInUse(ctx, await loadBook(ctx, undefined, { prices: false }))
  const wanted = new Set(changed)
  const dishes = (await needsOf(ctx, book)).filter(
    (d) => changed.length === 0 || d.ways.some((way) => [...way.keys()].some((i) => wanted.has(i))),
  )
  if (dishes.length === 0) return
  const stock = await held(ctx, [...new Set(dishes.flatMap((d) => d.ways.flatMap((w) => [...w.keys()])))])
  const report = dishes.map((dish): Dish => {
    const ways = dish.ways.map((way) => canMake(book, stock, way))
    // The way that gives the most portions speaks for the dish.
    const best = ways.toSorted((a, b) => (b.portions ?? Infinity) - (a.portions ?? Infinity))[0] as Made
    const freshAt =
      ways
        .flatMap((w) => w.freshAt ?? [])
        .sort()
        .at(-1) ?? null
    return {
      kind: dish.kind,
      id: dish.id,
      ...best,
      countNeeded: ways.some((w) => w.countNeeded),
      freshAt,
    }
  })
  await ctx.emit('stock.portions_changed', { dishes: report })
}

/** Says that what is on hand changed, where a menu listens. */
export async function levelsChanged(ctx: Ctx, ingredientIds: readonly string[]): Promise<void> {
  if (ctx.branchId && (await followsStock(ctx))) {
    await ctx.emit('stock.levels_changed', { ingredientIds: [...new Set(ingredientIds)] })
  }
}

/**
 * A bottle or a can is sold as it is bought. A dish without a recipe that has exactly the name of something counted in
 * pieces gets the one-line recipe, which the owner sees and can change like any other.
 */
export async function linkSoldAsBought(ctx: Ctx): Promise<void> {
  if (!ctx.branchId || !(await followsStock(ctx))) return
  await ctx.lock('stock.sold_as_bought')
  const pieces = await ctx.tx
    .selectFrom('stock.ingredient')
    .select(['id', 'name', 'nameAr'])
    .where('kind', '=', 'bought')
    .where('baseUnit', '=', 'pc')
    .where('status', '=', 'active')
    .where('category', '!=', 'packaging')
    .execute()
  if (pieces.length === 0) return
  const same = (a: string | null, b: string | null) =>
    a !== null && b !== null && a.trim().toLowerCase() === b.trim().toLowerCase()
  const made = await ctx.tx
    .selectFrom('stock.recipeVersion')
    .select('targetId')
    .where('kind', '=', 'item')
    .execute()
  const known = new Set(made.map((r) => r.targetId))
  for (const item of await itemIndex(ctx)) {
    if (known.has(item.id) || item.soldBy !== 'portion') continue
    const own = pieces.filter((p) => same(p.name, item.name) || same(p.nameAr, item.nameAr))
    const [only] = own
    if (own.length !== 1 || !only) continue
    const recipe = RecipeInput.parse({ outputQty: 1_000, lines: [{ ingredientId: only.id, qty: 1_000 }] })
    await saveRecipe(ctx, 'item', item.id, recipe)
  }
}

/** A recipe or a stand-in changed: every branch whose menu follows its stock looks again. */
export async function recipesChanged(ctx: Ctx): Promise<void> {
  for (const branch of await listBranches(ctx)) await levelsChanged(ctx.inBranch(branch.id), [])
}
