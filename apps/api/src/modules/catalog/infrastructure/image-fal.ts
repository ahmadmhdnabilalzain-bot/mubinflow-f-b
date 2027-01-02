/**
 * fal.ai through its queue: put the work in, ask how far it is, fetch the result. The shapes are those of fal's
 * official client (@fal-ai/client 1.11). No call has reached the real service yet.
 */
import { AiError } from '../../../platform/ai/types.ts'
import type { ImageAdapter } from './image-types.ts'

const QUEUE = 'https://queue.fal.run'
/** A test makes the waiting short. */
export const falWait = { ms: 1_500, tries: 160 }

const MODEL = /^[a-z0-9-]+(\/[a-z0-9._-]+)+$/i
/** Pictures are fetched from fal's own addresses only, whatever an answer says. */
const OWN_HOST = /^(.+\.)?fal\.(media|run|ai)$/

async function call(url: string, apiKey: string, fetcher: typeof fetch, body?: unknown) {
  const response = await fetcher(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: `Key ${apiKey}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(60_000),
    redirect: 'error',
  }).catch(() => {
    throw new AiError('unreachable')
  })
  if (response.status === 401 || response.status === 403) throw new AiError('wrong_key')
  if (response.status === 429) throw new AiError('provider_busy')
  // fal answers 422 when its safety filter or the model refuses the words.
  if (response.status === 422) throw new AiError('refused')
  if (!response.ok) throw new AiError(`provider_${response.status}`)
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (!data) throw new AiError('no_answer')
  return data
}

async function download(url: unknown, fetcher: typeof fetch): Promise<Buffer | null> {
  if (typeof url !== 'string') return null
  const inline = /^data:image\/[a-z]+;base64,(.+)$/.exec(url)?.[1]
  if (inline) return Buffer.from(inline, 'base64')
  const address = URL.canParse(url) ? new URL(url) : null
  if (address?.protocol !== 'https:' || !OWN_HOST.test(address.hostname)) return null
  const response = await fetcher(url, { signal: AbortSignal.timeout(60_000), redirect: 'error' }).catch(
    () => null,
  )
  return response?.ok ? Buffer.from(await response.arrayBuffer()) : null
}

export const makeWithFal: ImageAdapter = async ({ request, account, fetcher }) => {
  const { apiKey, model } = account
  if (!MODEL.test(model)) throw new AiError('wrong_model')
  const queued = await call(`${QUEUE}/${model}`, apiKey, fetcher, {
    prompt: request.prompt,
    num_images: request.count,
    image_size: 'square_hd',
    aspect_ratio: '1:1',
    output_format: 'jpeg',
    ...(request.photo
      ? { image_url: `data:${request.photo.mime};base64,${request.photo.data.toString('base64')}` }
      : {}),
  })
  const id = queued.request_id
  if (typeof id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(id)) throw new AiError('no_answer')
  // A request is asked after under the model's first two parts, as the official client does.
  const base = `${QUEUE}/${model.split('/').slice(0, 2).join('/')}/requests/${id}`
  for (let i = 0; ; i++) {
    const { status } = await call(`${base}/status`, apiKey, fetcher)
    if (status === 'COMPLETED') break
    if (status !== 'IN_QUEUE' && status !== 'IN_PROGRESS') throw new AiError('no_answer')
    if (i >= falWait.tries) throw new AiError('too_slow')
    await new Promise((resolve) => setTimeout(resolve, falWait.ms))
  }
  const result = await call(base, apiKey, fetcher)
  const images = Array.isArray(result.images) ? (result.images as { url?: unknown }[]) : []
  const got = await Promise.all(images.slice(0, request.count).map((i) => download(i?.url, fetcher)))
  const pictures = got.filter((p): p is Buffer => p !== null)
  if (pictures.length === 0) throw new AiError('no_answer')
  return pictures
}
