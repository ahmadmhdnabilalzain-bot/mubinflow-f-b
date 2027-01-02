/** The port to the services that make pictures. One file for each service beside this one. */
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { AiError } from '../../../platform/ai/types.ts'
import type { Services } from '../../../platform/services.ts'
import { makeWithFal } from './image-fal.ts'
import { makeWithGemini } from './image-gemini.ts'
import type { ImageAdapter, PictureRequest } from './image-types.ts'

export type PictureProvider = 'fal' | 'gemini'
const ADAPTERS: Record<PictureProvider, ImageAdapter> = { fal: makeWithFal, gemini: makeWithGemini }

let fetcher: typeof fetch = fetch
/** For tests: the stand-in answers in place of the services. */
export const setImageFetch = (next: typeof fetch | null) => {
  fetcher = next ?? fetch
}

/** The same shape and kind whatever came back. What is not a picture is dropped. */
async function even(data: Buffer): Promise<Buffer | null> {
  try {
    return await sharp(data).resize(1_024, 1_024, { fit: 'cover' }).jpeg({ quality: 88 }).toBuffer()
  } catch {
    return null
  }
}

/** Never called inside a transaction: a picture can take minutes. */
export async function makePictures(
  services: Services,
  provider: PictureProvider,
  request: PictureRequest,
  account: { apiKey: string; model: string },
): Promise<Buffer[]> {
  const { practice, practicePicture } = services.config.ai
  // Browser tests and demos: nothing is sent, and the file they name comes back.
  const raw =
    practice && practicePicture
      ? Array.from({ length: request.count }, async () => readFile(practicePicture))
      : await ADAPTERS[provider]({ request, account, fetcher })
  const pictures = (await Promise.all((await Promise.all(raw)).map(even))).filter((p) => p !== null)
  if (pictures.length === 0) throw new AiError('no_answer')
  return pictures
}
