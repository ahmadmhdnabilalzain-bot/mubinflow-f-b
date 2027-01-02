/**
 * One adapter for each provider, over plain https as the rest of the product calls outside services. The shapes
 * are those of each provider's official SDK. The addresses are written here, never taken from anybody.
 */
import { type AiAnswer, type AiCall, AiError, type AiFile, type AiUsage, type TextProvider } from './types.ts'

const TIME_LIMIT_MS = 180_000
const OUTPUT_TOKENS = 16_000

const isImage = (mime: string) => /^image\/(jpeg|png|webp|gif)$/.test(mime)

function checkFiles(files: readonly AiFile[] = []) {
  if (files.some((f) => f.mime !== 'application/pdf' && !isImage(f.mime))) throw new AiError('file_type')
  return files
}

async function post(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  fetcher: typeof fetch,
): Promise<Record<string, unknown>> {
  const response = await fetcher(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIME_LIMIT_MS),
    redirect: 'error',
  }).catch(() => {
    throw new AiError('unreachable')
  })
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null
  if (response.status === 401 || response.status === 403) throw new AiError('wrong_key')
  if (response.status === 429) throw new AiError('provider_busy')
  if (!response.ok) throw new AiError(`provider_${response.status}`)
  if (!data) throw new AiError('no_answer')
  return data
}

function parse(text: string, usage: AiUsage): AiAnswer {
  try {
    return { json: JSON.parse(text), usage }
  } catch {
    throw new AiError('no_answer', usage)
  }
}

const count = (n: unknown) => (typeof n === 'number' && n >= 0 ? Math.round(n) : 0)

/** Models new enough to be told how hard to think and to hand a declined request to another model. */
const RECENT_CLAUDE = /^claude-(fable|opus-5|sonnet-5-[56])/

const anthropic: AiCall = async (request, { apiKey, model }, fetcher) => {
  const content = [
    ...checkFiles(request.files).map((f) => ({
      type: isImage(f.mime) ? 'image' : 'document',
      source: { type: 'base64', media_type: f.mime, data: f.data.toString('base64') },
    })),
    { type: 'text', text: request.text },
  ]
  const recent = RECENT_CLAUDE.test(model)
  const format = { type: 'json_schema', schema: request.schema }
  const data = await post(
    'https://api.anthropic.com/v1/messages',
    {
      'x-api-key': apiKey,
      'anthropic-version': '2026-10-21',
      ...(recent ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
    },
    {
      model,
      max_tokens: request.maxOutputTokens ?? OUTPUT_TOKENS,
      ...(recent
        ? { fallbacks: 'default', output_config: { effort: 'medium', format } }
        : { output_config: { format } }),
      system: request.instructions,
      messages: [{ role: 'user', content }],
    },
    fetcher,
  )
  const used = (data.usage ?? {}) as Record<string, unknown>
  const usage = {
    inputTokens:
      count(used.input_tokens) +
      count(used.cache_creation_input_tokens) +
      count(used.cache_read_input_tokens),
    outputTokens: count(used.output_tokens),
  }
  if (data.stop_reason === 'refusal') throw new AiError('refused', usage)
  if (data.stop_reason === 'max_tokens') throw new AiError('too_long', usage)
  if (data.stop_reason !== 'end_turn') throw new AiError('no_answer', usage)
  const blocks = (data.content ?? []) as { type: string; text?: string }[]
  return parse(blocks.find((b) => b.type === 'text')?.text ?? '', usage)
}

const gemini: AiCall = async (request, { apiKey, model }, fetcher) => {
  const parts = [
    ...checkFiles(request.files).map((f) => ({
      inlineData: { mimeType: f.mime, data: f.data.toString('base64') },
    })),
    { text: request.text },
  ]
  const data = await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { 'x-goog-api-key': apiKey },
    {
      systemInstruction: { parts: [{ text: request.instructions }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: request.schema,
        maxOutputTokens: request.maxOutputTokens ?? OUTPUT_TOKENS,
      },
    },
    fetcher,
  )
  const used = (data.usageMetadata ?? {}) as Record<string, unknown>
  const usage = {
    inputTokens: count(used.promptTokenCount),
    outputTokens: count(used.candidatesTokenCount) + count(used.thoughtsTokenCount),
  }
  if ((data.promptFeedback as { blockReason?: string } | undefined)?.blockReason) {
    throw new AiError('refused', usage)
  }
  const candidate = (
    data.candidates as {
      finishReason?: string
      content?: { parts?: { text?: string; thought?: boolean }[] }
    }[]
  )?.[0]
  if (candidate?.finishReason === 'MAX_TOKENS') throw new AiError('too_long', usage)
  if (candidate?.finishReason !== 'STOP') throw new AiError(candidate ? 'refused' : 'no_answer', usage)
  const text = (candidate.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? '')
    .join('')
  return parse(text, usage)
}

const openai: AiCall = async (request, { apiKey, model }, fetcher) => {
  const url = (f: AiFile) => `data:${f.mime};base64,${f.data.toString('base64')}`
  const content = [
    ...checkFiles(request.files).map((f) =>
      isImage(f.mime)
        ? { type: 'input_image', image_url: url(f), detail: 'auto' }
        : { type: 'input_file', filename: 'document.pdf', file_data: url(f) },
    ),
    { type: 'input_text', text: request.text },
  ]
  const data = await post(
    'https://api.openai.com/v1/responses',
    { authorization: `Bearer ${apiKey}` },
    {
      model,
      instructions: request.instructions,
      input: [{ role: 'user', content }],
      text: { format: { type: 'json_schema', name: 'answer', strict: true, schema: request.schema } },
      max_output_tokens: request.maxOutputTokens ?? OUTPUT_TOKENS,
      // Nothing is kept on their side for later.
      store: false,
    },
    fetcher,
  )
  const used = (data.usage ?? {}) as Record<string, unknown>
  const usage = { inputTokens: count(used.input_tokens), outputTokens: count(used.output_tokens) }
  if (data.status === 'incomplete') {
    const reason = (data.incomplete_details as { reason?: string } | null)?.reason
    throw new AiError(reason === 'max_output_tokens' ? 'too_long' : 'refused', usage)
  }
  if (data.status !== 'completed') throw new AiError('no_answer', usage)
  const parts = ((data.output ?? []) as { type: string; content?: { type: string; text?: string }[] }[])
    .filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? [])
  if (parts.some((p) => p.type === 'refusal')) throw new AiError('refused', usage)
  return parse(parts.map((p) => (p.type === 'output_text' ? (p.text ?? '') : '')).join(''), usage)
}

export const providers: Record<TextProvider, AiCall> = { anthropic, gemini, openai }
