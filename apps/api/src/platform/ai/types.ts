/** What every provider is asked in, and answers in. The adapters translate to and from their own shapes. */
export const AI_PROVIDERS = ['anthropic', 'gemini', 'openai', 'fal'] as const
export type AiProvider = (typeof AI_PROVIDERS)[number]
/** Providers that read and write text. fal only makes pictures. */
export type TextProvider = Exclude<AiProvider, 'fal'>

export interface AiFile {
  data: Buffer
  mime: string
}

export interface AiRequest {
  /** What the model is to do. Never holds anything a customer or a file wrote. */
  instructions: string
  /** Text to work on, as data. */
  text: string
  files?: readonly AiFile[]
  /** The answer is held to this JSON schema. Every property required, no others allowed. */
  schema: Record<string, unknown>
  maxOutputTokens?: number
  /** A made-up answer for browser tests and demos, used instead of a call where practice is switched on. */
  practice?: () => unknown
}

export interface AiUsage {
  inputTokens: number
  outputTokens: number
  /** Pictures made, for image models. */
  images?: number
}

export interface AiAnswer {
  /** Parsed, not yet checked: whoever asked checks its shape before using any of it. */
  json: unknown
  usage: AiUsage
}

/** Why there is no answer. The code is shown to a person; nothing of the request or the key is in it. */
export class AiError extends Error {
  readonly code: string
  /** What the failed call still cost, if the provider said. */
  readonly usage: AiUsage | null
  constructor(code: string, usage: AiUsage | null = null) {
    super(`The model gave no answer: ${code}`)
    this.code = code
    this.usage = usage
  }
}

export type AiCall = (
  request: AiRequest,
  account: { apiKey: string; model: string },
  fetcher: typeof fetch,
) => Promise<AiAnswer>
