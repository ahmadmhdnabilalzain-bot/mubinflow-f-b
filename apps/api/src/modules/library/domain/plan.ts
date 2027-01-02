import type { Allergen } from '@mubinflow/contracts'
import {
  groupsOf,
  ingredientOf,
  inOwnUnit,
  type LibraryDish,
  type LibraryGroup,
  type LibraryOption,
  type OwnIngredient,
} from '@mubinflow/dish-library'

/** The section a dish goes into when the person did not choose one. */
export const COURSE_SECTIONS: Record<string, { name: string; nameAr: string }> = {
  breakfast: { name: 'Breakfast', nameAr: 'الفطور' },
  starter: { name: 'Starters', nameAr: 'المقبلات' },
  soup: { name: 'Soups', nameAr: 'الشوربات' },
  salad: { name: 'Salads', nameAr: 'السلطات' },
  main: { name: 'Main dishes', nameAr: 'الأطباق الرئيسية' },
  side: { name: 'Sides', nameAr: 'الأطباق الجانبية' },
  bakery: { name: 'Bakery', nameAr: 'المخبوزات' },
  dessert: { name: 'Desserts', nameAr: 'الحلويات' },
  hot_drink: { name: 'Hot drinks', nameAr: 'المشروبات الساخنة' },
  cold_drink: { name: 'Cold drinks', nameAr: 'المشروبات الباردة' },
  juice: { name: 'Juices and shakes', nameAr: 'العصائر والميلك شيك' },
  mocktail: { name: 'Mocktails', nameAr: 'المشروبات المنعشة' },
  cocktail: { name: 'Bar', nameAr: 'البار' },
  shisha: { name: 'Shisha', nameAr: 'الشيشة' },
}

/** Comes out of the tap: nobody buys or counts it, so it stays in the library's recipe and out of the venue's. */
const FROM_THE_TAP = new Set(['water'])

/** The ingredient keys the recipes of these dishes use, each once, most used first. */
export function ingredientsOf(
  dishes: readonly LibraryDish[],
  groups: readonly LibraryGroup[] = [],
): string[] {
  const uses = new Map<string, number>()
  const lines = [
    ...dishes.flatMap((d) => d.recipe),
    ...groups.flatMap((g) => g.options.flatMap((o) => o.adds)),
  ]
  for (const line of lines) {
    if (!FROM_THE_TAP.has(line.ingredient)) uses.set(line.ingredient, (uses.get(line.ingredient) ?? 0) + 1)
  }
  return [...uses.keys()].sort((a, b) => (uses.get(b) ?? 0) - (uses.get(a) ?? 0))
}

export interface Chosen {
  own: OwnIngredient
  gramsPerPiece: number | null
}

/**
 * The starter recipe of a dish in the venue's own ingredients, in milli base units. complete is false when an
 * ingredient was left out or cannot be said in the venue's unit.
 */
export function recipeFor(dish: Pick<LibraryDish, 'recipe'>, chosen: ReadonlyMap<string, Chosen>) {
  const lines = new Map<string, number>()
  let complete = true
  for (const line of dish.recipe) {
    if (FROM_THE_TAP.has(line.ingredient)) continue
    const of = ingredientOf(line.ingredient)
    const pick = chosen.get(line.ingredient)
    const qty =
      pick && inOwnUnit(line.qty, of.unit, pick.own.baseUnit, pick.gramsPerPiece ?? of.gramsPerPiece)
    const milli = qty ? Math.round(qty * 1_000) : 0
    if (!pick || milli <= 0) {
      complete = false
      continue
    }
    // Two library ingredients can be one in this store room, such as two kinds of rice.
    lines.set(pick.own.id, (lines.get(pick.own.id) ?? 0) + milli)
  }
  return { lines: [...lines].map(([ingredientId, qty]) => ({ ingredientId, qty })), complete }
}

/** The groups these dishes usually have, each once, with the dishes that ask it. */
export function groupsFor(dishes: readonly LibraryDish[]): { group: LibraryGroup; dishKeys: string[] }[] {
  const all = new Map<string, { group: LibraryGroup; dishKeys: string[] }>()
  for (const dish of dishes) {
    for (const group of groupsOf(dish)) {
      const found = all.get(group.key) ?? { group, dishKeys: [] }
      found.dishKeys.push(dish.key)
      all.set(group.key, found)
    }
  }
  return [...all.values()]
}

/** What an option puts in: the allergens it brings, and for an extra the energy it adds. */
export function optionFacts(kind: LibraryGroup['kind'], option: LibraryOption) {
  const added = option.adds.map((l) => ({ ...l, of: ingredientOf(l.ingredient) }))
  const kcal = added.reduce((sum, l) => sum + (l.qty * l.of.kcal) / (l.of.unit === 'pc' ? 1 : 100), 0)
  return {
    addsAllergens: [...new Set<Allergen>(added.flatMap((l) => l.of.allergens))],
    calories: kind === 'extra' && added.length > 0 ? Math.round(kcal) : null,
  }
}

/** The recipe of an option in the venue's ingredients. Null when it changes nothing in the store room. */
export function optionRecipe(option: LibraryOption, chosen: ReadonlyMap<string, Chosen>) {
  const added = recipeFor({ recipe: option.adds }, chosen)
  const removed = [...new Set(option.removes.flatMap((key) => chosen.get(key)?.own.id ?? []))]
  const lines = [
    ...added.lines.map((l) => ({ ...l, mode: 'add' as const, channels: [] })),
    // Nothing of it stays.
    ...removed.map((ingredientId) => ({ ingredientId, qty: 0, mode: 'remove' as const, channels: [] })),
  ]
  if (lines.length === 0 && option.scaleBp === 10_000) return null
  return { outputQty: 1_000, scaleBp: option.scaleBp, method: null, lines }
}
