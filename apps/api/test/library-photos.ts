import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { madeDir, manifestPath } from '../src/modules/library/application/shared.ts'

/** Approved library pictures, as the seller's script would leave them: a plain small file for each dish. */
export async function approveLibraryPictures(dataDir: string, keys: string[]) {
  await mkdir(madeDir(dataDir), { recursive: true })
  const entries: Record<string, unknown> = {}
  for (const [i, key] of keys.entries()) {
    const file = `${key}.jpg`
    const plain = sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 40 + i * 20, g: 90, b: 60 } },
    })
    await writeFile(path.join(madeDir(dataDir), file), await plain.jpeg().toBuffer())
    entries[key] = {
      file,
      provider: 'fal',
      model: 'test',
      style: 'daylight',
      styleVersion: 1,
      prompt: 'test',
      madeAt: '2026-01-01T00:00:00.000Z',
      approvedAt: '2026-01-01T00:00:00.000Z',
    }
  }
  await writeFile(manifestPath(dataDir), JSON.stringify(entries))
}
