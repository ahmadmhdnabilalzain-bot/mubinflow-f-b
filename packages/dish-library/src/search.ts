import { DISHES } from './dishes.ts'
import { nameFit, words } from './text.ts'
import type { Course, Cuisine, LibraryDish } from './types.ts'

export interface SearchFilter {
  course?: Course | undefined
  cuisine?: Cuisine | undefined
}

/** The dishes that fit what was typed, in either language, best first. Nothing typed: everything, as listed. */
export function searchDishes(text: string, filter: SearchFilter = {}): LibraryDish[] {
  const within = DISHES.filter(
    (d) =>
      (!filter.course || d.course === filter.course) && (!filter.cuisine || d.cuisine === filter.cuisine),
  )
  const typed = words(text)
  if (typed.length === 0) return within
  const scored = within.flatMap((dish) => {
    const score = Math.max(
      nameFit(typed, dish.name),
      nameFit(typed, dish.nameAr),
      ...dish.aliases.map((a) => nameFit(typed, a) * 0.95),
    )
    return score > 0 ? [{ dish, score }] : []
  })
  const best = Math.max(0, ...scored.map((s) => s.score))
  return (
    scored
      // When something fits well, far weaker guesses only get in the way.
      .filter((s) => s.score >= best * 0.6)
      .sort((a, b) => b.score - a.score || a.dish.name.localeCompare(b.dish.name))
      .map((s) => s.dish)
  )
}
