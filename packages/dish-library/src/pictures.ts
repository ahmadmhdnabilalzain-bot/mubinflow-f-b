import manifest from '../pictures/pictures.json' with { type: 'json' }
import type { LibraryDish } from './types.ts'

/** A photo of a dish. A dish without one has no picture: nothing is ever drawn in its place. */
export interface DishPicture {
  key: string
  kind: 'licensed' | 'ai'
  licence: string
  /** Where it came from. */
  source: string
  /** Shown beside the picture where the licence asks for it. */
  credit: string | null
  file: string
}

export interface FetchedPicture {
  file: string
  licence: string
  source: string
  credit: string
}

const FETCHED = manifest as Record<string, FetchedPicture | undefined>

export function pictureOf(dish: LibraryDish): DishPicture | null {
  const found = FETCHED[dish.key]
  return found ? { key: dish.key, kind: 'licensed', ...found } : null
}
