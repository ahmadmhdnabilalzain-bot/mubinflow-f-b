import type { Diet, PrepArea } from '@mubinflow/contracts'
import type { Course, Cuisine, LibraryDish, RecipeEntry } from './types.ts'

/**
 * One line of the library:
 * key, English, Arabic, other spellings ("a|b"), description, Arabic description, recipe ("ingredient quantity, ..."),
 * minutes, then anything that differs from the group.
 */
export type Row = readonly [
  key: string,
  name: string,
  nameAr: string,
  aliases: string,
  description: string,
  descriptionAr: string,
  recipe: string,
  minutes: number,
  more?: { claims?: readonly Diet[]; area?: PrepArea },
]

export function recipeOf(text: string): RecipeEntry[] {
  return text.split(',').map((part) => {
    const [ingredient = '', qty = ''] = part.trim().split(/\s+/)
    return { ingredient, qty: Number(qty) }
  })
}

export function group(
  course: Course,
  cuisine: Cuisine,
  prepArea: PrepArea,
  rows: readonly Row[],
): LibraryDish[] {
  return rows.map(([key, name, nameAr, aliases, description, descriptionAr, recipe, prepMinutes, more]) => ({
    key,
    name,
    nameAr,
    aliases: aliases ? aliases.split('|') : [],
    course,
    cuisine,
    description,
    descriptionAr,
    prepArea: more?.area ?? prepArea,
    prepMinutes,
    claims: more?.claims ?? [],
    recipe: recipeOf(recipe),
  }))
}
