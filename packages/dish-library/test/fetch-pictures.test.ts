import { describe, expect, it } from 'vitest'
import {
  choosePicture,
  type FoundImage,
  FREE_LICENCES,
  fetchPictures,
  searchUrl,
} from '../src/fetch-pictures.ts'

const image = (more: Partial<FoundImage> = {}): FoundImage => ({
  url: 'https://images.example/hummus.jpg',
  foreign_landing_url: 'https://photos.example/hummus',
  license: 'cc0',
  license_version: '1.0',
  creator: 'A Cook',
  width: 1200,
  height: 900,
  ...more,
})

describe('choosing a picture', () => {
  it('takes only what may be used and is large enough', () => {
    expect(choosePicture([image({ license: 'by-nc' }), image({ license: 'by' })], FREE_LICENCES)).toBeNull()
    expect(choosePicture([image({ license: 'by' })], [...FREE_LICENCES, 'by'])).not.toBeNull()
    expect(choosePicture([image({ license: 'by', creator: null })], ['by'])).toBeNull()
    expect(choosePicture([image({ width: 300 })], FREE_LICENCES)).toBeNull()
    expect(choosePicture([image({ mature: true })], FREE_LICENCES)).toBeNull()
    expect(choosePicture([image({ url: 'http://images.example/a.jpg' })], FREE_LICENCES)).toBeNull()
    expect(choosePicture([image({ url: 'https://images.example/a.svg' })], FREE_LICENCES)).toBeNull()
  })
})

describe('fetching pictures', () => {
  const run = async (answer: (url: string) => Response) => {
    const saved = new Map<string, number>()
    const recorded: Record<string, unknown> = {}
    const result = await fetchPictures(
      [
        { key: 'hummus', name: 'Hummus' },
        { key: 'kunafa', name: 'Cheese kunafa' },
      ],
      {
        fetch: async (url) => answer(url),
        save: async (file, data) => void saved.set(file, data.length),
        record: async (key, picture) => void Object.assign(recorded, { [key]: picture }),
        say: () => {},
      },
    )
    return { result, saved, recorded }
  }

  it('keeps licence, source and credit with each file, and goes on past a failure', async () => {
    const { result, saved, recorded } = await run((url) => {
      if (url === searchUrl('Cheese kunafa', FREE_LICENCES)) return new Response('no', { status: 429 })
      if (url.startsWith('https://api.openverse.org/')) return Response.json({ results: [image()] })
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } })
    })
    expect(result).toEqual({ fetched: 1, missing: ['kunafa'] })
    expect([...saved]).toEqual([['hummus.jpg', 3]])
    expect(recorded).toEqual({
      hummus: {
        file: 'hummus.jpg',
        licence: 'CC0 1.0',
        source: 'https://photos.example/hummus',
        credit: 'A Cook, CC0 1.0',
      },
    })
  })

  it('does not save a page that is not a picture', async () => {
    const { result, saved } = await run((url) =>
      url.startsWith('https://api.openverse.org/')
        ? Response.json({ results: [image()] })
        : new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    )
    expect(result.fetched).toBe(0)
    expect(saved.size).toBe(0)
  })
})
