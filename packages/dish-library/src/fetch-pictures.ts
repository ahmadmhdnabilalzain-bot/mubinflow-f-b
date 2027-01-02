import type { FetchedPicture } from './pictures.ts'

/**
 * Finding openly licensed photos for the dishes, through the Openverse search (api.openverse.org). Used by
 * scripts/library-pictures.ts. The network and the disk are passed in, so the choosing can be tested without them.
 */

export interface FoundImage {
  url: string
  foreign_landing_url: string
  license: string
  license_version?: string | null
  creator?: string | null
  title?: string | null
  width?: number | null
  height?: number | null
  mature?: boolean
}

/**
 * cc0 and pdm ask for nothing. "by" asks for the credit to be shown wherever the picture is, which the guest screens do
 * not do yet, so it is only taken when asked for.
 */
export const FREE_LICENCES = ['cc0', 'pdm'] as const

export const searchUrl = (name: string, licences: readonly string[]) =>
  `https://api.openverse.org/v1/images/?${new URLSearchParams({
    q: `${name} food`,
    license: licences.join(','),
    category: 'photograph',
    mature: 'false',
    page_size: '10',
  })}`

const LABEL: Record<string, string> = { cc0: 'CC0', pdm: 'Public domain', by: 'CC BY' }

/** The first result that may be used and is large enough for a menu, or null. */
export function choosePicture(
  results: readonly FoundImage[],
  licences: readonly string[],
): FoundImage | null {
  return (
    results.find(
      (r) =>
        licences.includes(r.license) &&
        !r.mature &&
        Math.min(r.width ?? 0, r.height ?? 0) >= 500 &&
        r.url.startsWith('https://') &&
        /\.(jpe?g|png)$/i.test(new URL(r.url).pathname) &&
        (r.license !== 'by' || Boolean(r.creator)),
    ) ?? null
  )
}

export function entryFor(key: string, image: FoundImage): FetchedPicture {
  const licence = [LABEL[image.license] ?? image.license, image.license_version].filter(Boolean).join(' ')
  const who = image.creator ? `${image.creator}, ` : ''
  return {
    file: `${key}${/\.png$/i.test(new URL(image.url).pathname) ? '.png' : '.jpg'}`,
    licence,
    source: image.foreign_landing_url,
    credit: `${who}${licence}`.slice(0, 300),
  }
}

export interface Fetching {
  fetch: (url: string) => Promise<Response>
  save: (file: string, data: Uint8Array) => Promise<void>
  /** Called after each picture, so that an interrupted run loses nothing. */
  record: (key: string, picture: FetchedPicture) => Promise<void>
  say: (line: string) => void
}

const MAX_BYTES = 10 * 1024 * 1024

/** Fetches a picture for each dish. One that cannot be had is reported and the others go on. */
export async function fetchPictures(
  dishes: readonly { key: string; name: string }[],
  io: Fetching,
  licences: readonly string[] = FREE_LICENCES,
): Promise<{ fetched: number; missing: string[] }> {
  const missing: string[] = []
  let fetched = 0
  for (const dish of dishes) {
    try {
      const found = await io.fetch(searchUrl(dish.name, licences))
      if (!found.ok) throw new Error(`the search answered ${found.status}`)
      const { results } = (await found.json()) as { results: FoundImage[] }
      const image = choosePicture(results, licences)
      if (!image) throw new Error('nothing openly licensed and large enough')
      const file = await io.fetch(image.url)
      const type = file.headers.get('content-type') ?? ''
      if (!file.ok || !/^image\/(jpeg|png)/.test(type))
        throw new Error(`not a picture (${file.status} ${type})`)
      const data = new Uint8Array(await file.arrayBuffer())
      if (data.length === 0 || data.length > MAX_BYTES) throw new Error('empty or larger than 10 MB')
      const entry = entryFor(dish.key, image)
      await io.save(entry.file, data)
      await io.record(dish.key, entry)
      fetched += 1
      io.say(`${dish.key}: ${entry.licence}, ${entry.source}`)
    } catch (error) {
      missing.push(dish.key)
      io.say(`${dish.key}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return { fetched, missing }
}
