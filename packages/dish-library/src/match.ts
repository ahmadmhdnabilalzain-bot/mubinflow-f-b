import { INGREDIENTS } from './ingredients.ts'
import { nameFit, words } from './text.ts'
import type { LibraryIngredient } from './types.ts'

/** What a venue already has in its store room, as far as matching needs it. */
export interface OwnIngredient {
  id: string
  name: string
  nameAr: string | null
  baseUnit: 'g' | 'ml' | 'pc'
}

export interface IngredientMatch {
  /** sure: the same thing under the same name. unsure: ask. new: the venue has nothing like it. */
  kind: 'sure' | 'unsure' | 'new'
  /** Best first. With sure the first one is it. */
  candidates: OwnIngredient[]
}

/** "Tomatoes" and "tomato", "Eggs" and "egg". */
const singular = (name: string) =>
  words(name)
    .map((w) => w.replace(/(oe)?s$/, (_, oe) => (oe ? 'o' : '')))
    .join(' ')

/** Every name the library gives an ingredient of its own, and which one that is. */
const NAMED = new Map(
  INGREDIENTS.flatMap((i) => [i.name, i.nameAr].map((n) => [singular(n), i.key] as const)),
)

/** Whether the venue's ingredient is plainly something else, as "Olive oil" is when vegetable oil is wanted. */
function isAnother(own: OwnIngredient, wanted: LibraryIngredient): boolean {
  const known = NAMED.get(singular(own.name))
  return known !== undefined && known !== wanted.key
}

export function matchIngredient(wanted: LibraryIngredient, own: readonly OwnIngredient[]): IngredientMatch {
  const names = [wanted.name, wanted.nameAr, ...wanted.aliases]
  const exact = new Set(names.map(singular))
  const same = own.filter((o) => exact.has(singular(o.name)) || (o.nameAr && exact.has(singular(o.nameAr))))
  // Different things under one of its names, or counted differently (pieces against grams), are for a person to
  // decide. The very same name twice, as two servers can make it, is not: either one will do.
  const alike = same.toSorted((a, b) => a.id.localeCompare(b.id))
  const first = alike[0]
  if (first && alike.every((o) => singular(o.name) === singular(first.name) && o.baseUnit === wanted.unit)) {
    return { kind: 'sure', candidates: alike }
  }

  const close = own
    .filter((o) => same.includes(o) || !isAnother(o, wanted))
    .map((o) => {
      const theirs = [o.name, ...(o.nameAr ? [o.nameAr] : [])]
      const score = Math.max(
        ...theirs.flatMap((theirName) =>
          names.flatMap((name) => [nameFit(words(name), theirName), nameFit(words(theirName), name)]),
        ),
      )
      return { o, score: same.includes(o) ? 2 : score }
    })
    .filter((c) => c.score >= 0.75)
    .sort((a, b) => b.score - a.score || a.o.name.localeCompare(b.o.name))
    .slice(0, 5)
    .map((c) => c.o)
  return { kind: close.length > 0 ? 'unsure' : 'new', candidates: close }
}

/**
 * A recipe quantity in the unit the venue counts in. Null when there is no way to say it: grams against millilitres
 * is taken one for one, as kitchens do; pieces need the weight of one piece.
 */
export function inOwnUnit(
  qty: number,
  from: 'g' | 'ml' | 'pc',
  to: 'g' | 'ml' | 'pc',
  gramsPerPiece: number | null,
): number | null {
  if (from === to || (from !== 'pc' && to !== 'pc')) return qty
  if (!gramsPerPiece) return null
  return from === 'pc' ? qty * gramsPerPiece : qty / gramsPerPiece
}
