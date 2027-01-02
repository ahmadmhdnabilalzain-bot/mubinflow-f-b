/** Recipes as they are cooked while something stands in for something else. Pure. */
import type { Book } from './recipes.ts'

export interface InUse {
  from: string
  to: string
  /** 10000 = the same quantity. */
  ratioBp: number
  /** Recipes it applies to, by what they are the recipe of. Empty: every recipe. */
  targets: readonly string[]
}

/**
 * The same book with every affected recipe rewritten. The recipes themselves are not changed. Leaving something out
 * also leaves out its stand-in.
 */
export function substituted<B extends Book>(book: B, inUse: readonly InUse[]): B {
  if (inUse.length === 0) return book
  return {
    ...book,
    recipe: (kind: 'item' | 'option' | 'prep', targetId: string) => {
      const recipe = book.recipe(kind, targetId)
      if (!recipe) return recipe
      let changed = false
      const lines = recipe.lines.map((line) => {
        const swap = inUse.find(
          (s) => s.from === line.ingredientId && (s.targets.length === 0 || s.targets.includes(targetId)),
        )
        // A prepared item is never made of itself.
        if (!swap || (kind === 'prep' && swap.to === targetId)) return line
        changed = true
        return { ...line, ingredientId: swap.to, qty: Math.round((line.qty * swap.ratioBp) / 10_000) }
      })
      return changed ? { ...recipe, lines } : recipe
    },
  }
}
