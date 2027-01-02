import { microToFils } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { itemIndex } from '../../catalog/index.ts'
import { price, type Recipe, unitCosts, usableQuantities } from '../domain/recipes.ts'
import { type LoadedBook, loadBook } from './book.ts'

export interface CostChanges {
  /** Ingredients whose buying price moves, in basis points: 1000 is ten percent dearer. */
  ingredientBp?: ReadonlyMap<string, number>
  /** Dishes whose own recipe gets bigger or smaller, in basis points. */
  portionBp?: ReadonlyMap<string, number>
}

export interface CostIf {
  /** One portion, or one kilogram when sold by weight. */
  costFils: number
  costIfFils: number
  /** Some ingredient was never bought, so the cost is too low. */
  incomplete: boolean
}

function withChanges(book: LoadedBook, changes: CostChanges): LoadedBook {
  const bought: LoadedBook['bought'] = (id) => {
    const now = book.bought(id)
    const change = changes.ingredientBp?.get(id)
    return now === null || !change ? now : Math.round((now * (10_000 + change)) / 10_000)
  }
  const recipe: LoadedBook['recipe'] = (kind, id) => {
    const found = book.recipe(kind, id)
    const change = kind === 'item' ? changes.portionBp?.get(id) : undefined
    if (!found || !change) return found
    const lines: Recipe['lines'] = found.lines.map((line) =>
      line.mode === 'add' ? { ...line, qty: Math.round((line.qty * (10_000 + change)) / 10_000) } : line,
    )
    return { ...found, lines }
  }
  const changed = { ...book, bought, recipe }
  changed.unit = unitCosts(changed, bought)
  return changed
}

/** What each dish's recipe costs today, and what it would cost after the changes. Nothing is written. */
export async function costsIf(ctx: Ctx, changes: CostChanges): Promise<Map<string, CostIf>> {
  const book = await loadBook(ctx)
  const after = withChanges(book, changes)
  const found = new Map<string, CostIf>()
  for (const item of await itemIndex(ctx)) {
    const byWeight = item.soldBy === 'weight'
    const cost = (from: LoadedBook) => {
      const sold = { menuItemId: item.id, qty: byWeight ? 1_000_000 : 1_000, byWeight, options: [] }
      const usable = usableQuantities(from, sold)
      return usable ? price(from, usable, from.unit) : null
    }
    const now = cost(book)
    const then = cost(after)
    if (!now || !then) continue
    found.set(item.id, {
      costFils: microToFils(now.totalMicro),
      costIfFils: microToFils(then.totalMicro),
      incomplete: now.incomplete || then.incomplete,
    })
  }
  return found
}
