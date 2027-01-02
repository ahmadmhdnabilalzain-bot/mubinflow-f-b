/**
 * The photos of the library's dishes. Some are openly licensed photos that came with the program; the rest are
 * pictures the seller had a model make once and approved (scripts/library-make-pictures.ts), kept in storage with
 * where each came from. A real photo wins over a made one.
 */
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { type DishPicture, type LibraryDish, pictureOf } from '@mubinflow/dish-library'
import { z } from 'zod'

/** Where the fetched photos lie. A test points it elsewhere. */
export const fetched = {
  dir: path.join(import.meta.dirname, '../../../../../../packages/dish-library/pictures'),
}

export const MadeEntry = z.object({
  file: z.string().regex(/^[a-z0-9_-]{1,90}\.jpg$/),
  provider: z.string(),
  model: z.string(),
  style: z.string(),
  styleVersion: z.int(),
  prompt: z.string(),
  madeAt: z.string(),
  approvedAt: z.string(),
})
export type MadeEntry = z.infer<typeof MadeEntry>
const Manifest = z.record(z.string(), MadeEntry)

/** The seller's store of approved made pictures inside the data directory. */
export const madeDir = (dataDir: string) => path.join(dataDir, 'library-pictures')
export const manifestPath = (dataDir: string) => path.join(madeDir(dataDir), 'approved.json')

const cache = new Map<string, { at: number; entries: z.infer<typeof Manifest> }>()
export function approvedPictures(dataDir: string): z.infer<typeof Manifest> {
  const file = manifestPath(dataDir)
  const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs
  if (at === undefined) return {}
  const held = cache.get(file)
  if (held?.at === at) return held.entries
  const entries = Manifest.parse(JSON.parse(readFileSync(file, 'utf8')))
  cache.set(file, { at, entries })
  return entries
}

export type LibraryPhoto = DishPicture & { path: string }

export function libraryPhoto(dataDir: string, dish: LibraryDish): LibraryPhoto | null {
  const real = pictureOf(dish)
  if (real) return { ...real, path: path.join(fetched.dir, path.basename(real.file)) }
  const made = approvedPictures(dataDir)[dish.key]
  if (!made) return null
  return {
    key: dish.key,
    kind: 'ai',
    licence: 'Made by an image model',
    source: `${made.provider} ${made.model}, style ${made.style} ${made.styleVersion}`,
    credit: null,
    file: made.file,
    path: path.join(madeDir(dataDir), made.file),
  }
}
