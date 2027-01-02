import manifest from '../pictures/pictures.json' with { type: 'json' }
import { DRAWINGS } from './art.ts'
import type { Course, LibraryDish } from './types.ts'

export interface DishPicture {
  /** The slot the picture fills. Dishes sharing a drawing share its key. */
  key: string
  kind: 'own' | 'licensed' | 'ai'
  licence: string
  /** Where it came from. */
  source: string
  /** Shown beside the picture where the licence asks for it. */
  credit: string | null
  /** A file in packages/dish-library/pictures, or null for a drawing. */
  file: string | null
}

export interface FetchedPicture {
  file: string
  licence: string
  source: string
  credit: string
}

const FETCHED = manifest as Record<string, FetchedPicture | undefined>

const drawing = (course: Course): DishPicture => ({
  key: `drawing-${course}`,
  kind: 'own',
  licence: 'Drawn for MubinFlow',
  source: 'packages/dish-library/src/art.ts',
  credit: null,
  file: null,
})

export function pictureOf(dish: LibraryDish): DishPicture {
  const found = FETCHED[dish.key]
  if (!found) return drawing(dish.course)
  return { key: dish.key, kind: 'licensed', ...found }
}

/** The drawing behind a picture key, if it is one. */
export function drawingOf(key: string): string | undefined {
  return key.startsWith('drawing-') ? DRAWINGS[key.slice('drawing-'.length) as Course] : undefined
}
