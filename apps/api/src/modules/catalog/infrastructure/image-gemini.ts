/**
 * Google's image model ("Nano Banana") through the Gemini API, one picture a call. The shapes are those of Google's
 * official SDK (@google/genai 3.12). No call has reached the real service yet.
 */
import { AiError } from '../../../platform/ai/types.ts'
import type { ImageAdapter, ImageCall } from './image-types.ts'

const API = 'https://generativelanguage.googleapis.com/v1beta/models'
const TIME_LIMIT_MS = 180_000

interface Answer {
  promptFeedback?: { blockReason?: string }
  candidates?: { finishReason?: string; content?: { parts?: { inlineData?: { data?: string } }[] } }[]
}

async function one({ request, account, fetcher }: ImageCall): Promise<Buffer> {
  const response = await fetcher(`${API}/${encodeURIComponent(account.model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': account.apiKey },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: request.prompt },
            ...(request.photo
              ? [
                  {
                    inlineData: { mimeType: request.photo.mime, data: request.photo.data.toString('base64') },
                  },
                ]
              : []),
          ],
        },
      ],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1' } },
    }),
    signal: AbortSignal.timeout(TIME_LIMIT_MS),
    redirect: 'error',
  }).catch(() => {
    throw new AiError('unreachable')
  })
  if (response.status === 401 || response.status === 403) throw new AiError('wrong_key')
  if (response.status === 429) throw new AiError('provider_busy')
  if (!response.ok) throw new AiError(`provider_${response.status}`)
  const answer = (await response.json().catch(() => null)) as Answer | null
  const data = answer?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data
  if (data) return Buffer.from(data, 'base64')
  const refused =
    answer?.promptFeedback?.blockReason ||
    /SAFETY|PROHIBITED|BLOCK/.test(answer?.candidates?.[0]?.finishReason ?? '')
  throw new AiError(refused ? 'refused' : 'no_answer')
}

export const makeWithGemini: ImageAdapter = async (call) => {
  const pictures: Buffer[] = []
  let problem: unknown
  for (let i = 0; i < call.request.count; i++) {
    try {
      pictures.push(await one(call))
    } catch (error) {
      problem = error
      // A wrong key or a full queue will not be different a moment later.
      if (error instanceof AiError && ['wrong_key', 'provider_busy', 'unreachable'].includes(error.code))
        break
    }
  }
  if (pictures.length === 0) throw problem
  return pictures
}
