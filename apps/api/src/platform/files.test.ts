import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { FileStore } from './files.ts'

let dir: string
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'mf-files-'))
})
afterAll(() => rm(dir, { recursive: true, force: true }))

// Dishes that share a drawing ask for the same small copy at the same moment.
it('keeps one file when the same one is written many times at once', async () => {
  const store = new FileStore(dir)
  const id = '01900000-0000-7000-8000-000000000001'
  const data = Buffer.alloc(200_000, 7)
  await Promise.all(Array.from({ length: 20 }, () => store.write(id, data, '.160.webp')))
  expect((await store.read(id, '.160.webp')).equals(data)).toBe(true)
})
