/**
 * Answers as the three providers do, for tests: the same addresses, headers and shapes, with whatever the test
 * wants inside, including nonsense. Nothing leaves the machine.
 */
export interface Asked {
  provider: 'anthropic' | 'gemini' | 'openai'
  model: string
  key: string
  /** The whole request as it would have been sent. */
  body: string
}

export type Reply =
  /** An answer: what the model wrote, as an object or as raw text. */
  | { json: unknown }
  | { raw: string }
  | { refused: true }
  | { cutOff: true }
  | { status: number }
  | { broken: string }
  | { down: true }

const USAGE = { input: 1_000, output: 200 }

const shapes: Record<Asked['provider'], (text: string, stopped: 'done' | 'refused' | 'cut') => unknown> = {
  anthropic: (text, stopped) => ({
    type: 'message',
    stop_reason: stopped === 'done' ? 'end_turn' : stopped === 'cut' ? 'max_tokens' : 'refusal',
    content: [{ type: 'text', text }],
    usage: { input_tokens: USAGE.input, output_tokens: USAGE.output },
  }),
  gemini: (text, stopped) => ({
    candidates: [
      {
        finishReason: stopped === 'done' ? 'STOP' : stopped === 'cut' ? 'MAX_TOKENS' : 'SAFETY',
        content: { role: 'model', parts: [{ text }] },
      },
    ],
    usageMetadata: { promptTokenCount: USAGE.input, candidatesTokenCount: USAGE.output },
  }),
  openai: (text, stopped) => ({
    status: stopped === 'cut' ? 'incomplete' : 'completed',
    incomplete_details: stopped === 'cut' ? { reason: 'max_output_tokens' } : null,
    output: [
      {
        type: 'message',
        content: [stopped === 'refused' ? { type: 'refusal', refusal: 'No' } : { type: 'output_text', text }],
      },
    ],
    usage: { input_tokens: USAGE.input, output_tokens: USAGE.output },
  }),
}

export function standIn(reply: (asked: Asked) => Reply) {
  const asked: Asked[] = []
  const fetcher = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    const provider = url.includes('anthropic')
      ? 'anthropic'
      : url.includes('googleapis')
        ? 'gemini'
        : 'openai'
    const model =
      provider === 'gemini'
        ? (/models\/([^:]+):/.exec(url)?.[1] ?? '')
        : (JSON.parse(init.body).model as string)
    const key =
      init.headers['x-api-key'] ??
      init.headers['x-goog-api-key'] ??
      (init.headers.authorization ?? '').replace('Bearer ', '')
    const request: Asked = { provider, model, key, body: init.body }
    asked.push(request)
    const r = reply(request)
    if ('down' in r) throw new TypeError('fetch failed')
    if ('status' in r) return new Response('{"error":{}}', { status: r.status })
    if ('broken' in r) return new Response(r.broken, { status: 200 })
    const stopped = 'refused' in r ? 'refused' : 'cutOff' in r ? 'cut' : 'done'
    const text = 'raw' in r ? r.raw : 'json' in r ? JSON.stringify(r.json) : ''
    return new Response(JSON.stringify(shapes[provider](text, stopped)), { status: 200 })
  }) as unknown as typeof fetch
  return { fetcher, asked }
}
