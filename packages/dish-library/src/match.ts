import { nameFit, normalize, words } from './text.ts'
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

export function matchIngredient(wanted: LibraryIngredient, own: readonly OwnIngredient[]): IngredientMatch {
  const names = [wanted.name, wanted.nameAr, ...wanted.aliases]
  const exact = new Set(names.map(singular))
  const same = own.filter((o) => exact.has(singular(o.name)) || (o.nameAr && exact.has(singular(o.nameAr))))
  // The same name twice, or counted differently (pieces against grams), is for a person to decide.
  const first = same[0]
  if (first && same.length === 1 && first.baseUnit === wanted.unit) return { kind: 'sure', candidates: same }

  const close = own
    .map((o) => {
      const theirs = [o.name, ...(o.nameAr ? [o.nameAr] : [])]
      const score = Math.max(
        ...theirs.flatMap((theirName) =>
          names.flatMap((name) => [nameFit(words(name), theirName), nameFit(words(theirName), name)]),
        ),
      )
      return { o, score: same.includes(o) ? 2 : score }
    })
    .filter((c) => c.score >= 0.75 && normalize(c.o.name) !== '')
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
