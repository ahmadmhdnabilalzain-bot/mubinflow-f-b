import type { Channel, RecipeLine } from '@mubinflow/contracts'
import { costOf, grossQty, type MicroAed, type QtyMilli, roundDiv, type UnitCostMicro } from '@mubinflow/core'

/** What a recipe needs to know about an ingredient. */
export interface IngredientFacts {
  id: string
  kind: 'bought' | 'prepared'
  /** Prepared items kept in stock are taken from stock as they are, not broken into their parts. */
  stocked: boolean
  usableBp: number
  packaging: boolean
}

export interface Recipe {
  outputQty: QtyMilli
  scaleBp: number
  lines: readonly RecipeLine[]
}

export interface Book {
  ingredient(id: string): IngredientFacts | undefined
  recipe(kind: 'item' | 'option' | 'prep', targetId: string): Recipe | undefined
}

export interface Sold {
  menuItemId: string | null
  /** Thousandths of a portion, or milligrams x 1000 for dishes sold by weight. */
  qty: QtyMilli
  byWeight?: boolean
  options: readonly { optionId: string; qty: number }[]
  /** Left out: every line counts, whatever channel it is for. */
  channel?: Channel | undefined
}

const ratio = (qty: number, times: number, over: number) =>
  Number(roundDiv(BigInt(qty) * BigInt(times), BigInt(over)))
const applies = (line: RecipeLine, channel: Channel | undefined) =>
  line.channels.length === 0 || (channel !== undefined && line.channels.includes(channel))

/**
 * The usable quantities that end up in what was sold. Sizes scale the dish (not its packaging), options add
 * or take out ingredients. Returns null when neither the dish nor any chosen option has a recipe.
 */
export function usableQuantities(book: Book, sold: Sold): Map<string, QtyMilli> | null {
  const base = sold.menuItemId ? book.recipe('item', sold.menuItemId) : undefined
  const options = sold.options.flatMap((o) => {
    const recipe = book.recipe('option', o.optionId)
    return recipe ? [{ recipe, count: o.qty }] : []
  })
  if (!base && options.length === 0) return null
  const scale = options.reduce((s, o) => ratio(s, o.recipe.scaleBp, 10_000), 10_000)
  // Options are counted per portion. Something sold by weight gets them once.
  const portions = sold.byWeight ? 1_000 : sold.qty
  const total = new Map<string, QtyMilli>()
  const add = (id: string, qty: number) => total.set(id, (total.get(id) ?? 0) + qty)

  for (const line of base?.lines ?? []) {
    if (line.mode !== 'add' || !applies(line, sold.channel) || !base) continue
    const packaging = book.ingredient(line.ingredientId)?.packaging
    const amount = ratio(line.qty, sold.qty, base.outputQty)
    add(line.ingredientId, packaging ? amount : ratio(amount, scale, 10_000))
  }
  for (const { recipe, count } of options) {
    for (const line of recipe.lines) {
      if (line.mode === 'add' && applies(line, sold.channel)) {
        add(line.ingredientId, ratio(line.qty * count, portions, 1_000))
      }
    }
  }
  // Leaving something out comes last, so it wins over sizes and extras.
  for (const { recipe } of options) {
    for (const line of recipe.lines) {
      if (line.mode !== 'remove') continue
      const now = total.get(line.ingredientId)
      if (now === undefined) continue
      const left = line.qty === 0 ? 0 : Math.max(0, now - ratio(line.qty, portions, 1_000))
      if (left === 0) total.delete(line.ingredientId)
      else total.set(line.ingredientId, left)
    }
  }
  return total
}

/** What has to leave the store room for these usable quantities, after trimming and cooking losses. */
export function fromStock(book: Book, usable: ReadonlyMap<string, QtyMilli>): Map<string, QtyMilli> {
  const out = new Map<string, QtyMilli>()
  const take = (id: string, qty: QtyMilli, path: readonly string[]) => {
    if (path.includes(id)) throw new RangeError(`Recipe loop: ${[...path, id].join(' > ')}`)
    const facts = book.ingredient(id)
    const gross = grossQty(qty, facts?.usableBp ?? 10_000)
    const recipe = facts?.kind === 'prepared' && !facts.stocked ? book.recipe('prep', id) : undefined
    if (!recipe) {
      out.set(id, (out.get(id) ?? 0) + gross)
      return
    }
    for (const line of recipe.lines) {
      if (line.mode === 'add')
        take(line.ingredientId, ratio(line.qty, gross, recipe.outputQty), [...path, id])
    }
  }
  for (const [id, qty] of usable) take(id, qty, [])
  return out
}

/**
 * Cost of one base unit. Prepared items cost what their recipe costs for one unit of what it makes.
 * Null when a needed ingredient was never bought.
 */
export function unitCosts(
  book: Book,
  bought: (id: string) => UnitCostMicro | null,
): (id: string) => { cost: UnitCostMicro; missing: string[] } {
  const known = new Map<string, { cost: UnitCostMicro; missing: string[] }>()
  const unit = (id: string, path: readonly string[]): { cost: UnitCostMicro; missing: string[] } => {
    const seen = known.get(id)
    if (seen) return seen
    if (path.includes(id)) throw new RangeError(`Recipe loop: ${[...path, id].join(' > ')}`)
    const facts = book.ingredient(id)
    let result: { cost: UnitCostMicro; missing: string[] }
    if (facts?.kind !== 'prepared') {
      const cost = bought(id)
      result = { cost: cost ?? 0, missing: cost === null ? [id] : [] }
    } else {
      const recipe = book.recipe('prep', id)
      if (!recipe) result = { cost: 0, missing: [id] }
      else {
        let micro = 0
        const missing = new Set<string>()
        for (const line of recipe.lines) {
          if (line.mode !== 'add') continue
          const inner = unit(line.ingredientId, [...path, id])
          const gross = grossQty(line.qty, book.ingredient(line.ingredientId)?.usableBp ?? 10_000)
          micro += costOf(gross, inner.cost)
          for (const m of inner.missing) missing.add(m)
        }
        result = { cost: ratio(micro, 1_000, recipe.outputQty), missing: [...missing] }
      }
    }
    known.set(id, result)
    return result
  }
  return (id) => unit(id, [])
}

export interface Priced {
  shares: { ingredientId: string; qty: QtyMilli; grossQty: QtyMilli; costMicro: MicroAed; missing: boolean }[]
  totalMicro: MicroAed
  incomplete: boolean
}

/** Each ingredient's share of what something costs. */
export function price(
  book: Book,
  usable: ReadonlyMap<string, QtyMilli>,
  unit: ReturnType<typeof unitCosts>,
): Priced {
  const shares = [...usable].map(([ingredientId, qty]) => {
    const gross = grossQty(qty, book.ingredient(ingredientId)?.usableBp ?? 10_000)
    const { cost, missing } = unit(ingredientId)
    return { ingredientId, qty, grossQty: gross, costMicro: costOf(gross, cost), missing: missing.length > 0 }
  })
  return {
    shares,
    totalMicro: shares.reduce((s, x) => s + x.costMicro, 0),
    incomplete: shares.some((s) => s.missing),
  }
}

/** Every ingredient a recipe contains, going down through prepared items. */
export function allIngredients(
  book: Book,
  lines: readonly RecipeLine[],
  seen = new Set<string>(),
): Set<string> {
  for (const line of lines) {
    if (line.mode !== 'add' || seen.has(line.ingredientId)) continue
    seen.add(line.ingredientId)
    const recipe =
      book.ingredient(line.ingredientId)?.kind === 'prepared'
        ? book.recipe('prep', line.ingredientId)
        : undefined
    if (recipe) allIngredients(book, recipe.lines, seen)
  }
  return seen
}
