/**
 * Fetches openly licensed photos for the Dish Library, with their licence, source and credit.
 *   node scripts/library-pictures.ts                 every dish that has no photo
 *   node scripts/library-pictures.ts hummus kunafa   these dishes, also when they have a photo
 *   node scripts/library-pictures.ts --allow-by      also CC BY photos (show their credit wherever they are used)
 * Writes packages/dish-library/pictures. Look at every picture before committing it: a search finds the wrong dish
 * now and then. Needs access to api.openverse.org and to the hosts the pictures are on.
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { DISHES } from '../packages/dish-library/src/dishes.ts'
import { FREE_LICENCES, fetchPictures } from '../packages/dish-library/src/fetch-pictures.ts'
import type { FetchedPicture } from '../packages/dish-library/src/pictures.ts'

const dir = path.join(import.meta.dirname, '../packages/dish-library/pictures')
const manifestFile = path.join(dir, 'pictures.json')
const manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as Record<string, FetchedPicture>

const args = process.argv.slice(2)
const named = args.filter((a) => !a.startsWith('--'))
const dishes = DISHES.filter((d) => (named.length ? named.includes(d.key) : !manifest[d.key]))

const result = await fetchPictures(
  dishes,
  {
    // The service asks automated callers to say who they are. No personal details.
    fetch: (url) => fetch(url, { headers: { 'user-agent': 'dish-library-pictures/1.0' } }),
    save: (file, data) => writeFile(path.join(dir, file), data),
    record: async (key, picture) => {
      manifest[key] = picture
      await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
    },
    say: (line) => process.stdout.write(`${line}\n`),
  },
  args.includes('--allow-by') ? [...FREE_LICENCES, 'by'] : FREE_LICENCES,
)
process.stdout.write(`${result.fetched} fetched, ${result.missing.length} still without a photo\n`)
